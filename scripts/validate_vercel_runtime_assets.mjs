import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, normalize, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const dataRoot = join(root, "data");

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function addPath(paths, value) {
  if (typeof value === "string" && value.startsWith("data/")) paths.add(value);
}

function expandBraces(pattern) {
  const start = pattern.indexOf("{");
  if (start < 0) return [pattern];
  const end = pattern.indexOf("}", start + 1);
  if (end < 0) return [pattern];
  const alternatives = pattern.slice(start + 1, end).split(",");
  return alternatives.flatMap((alternative) => expandBraces(
    `${pattern.slice(0, start)}${alternative}${pattern.slice(end + 1)}`,
  ));
}

// Vercel's includeFiles/excludeFiles use glob syntax. Keep this small matcher
// local so this guard does not add a production dependency or rely on the
// shape of node_modules being present in a Vercel build environment.
function globToRegExp(pattern) {
  let expression = "^";
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index];
    if (character === "*") {
      if (pattern[index + 1] === "*") {
        index += 1;
        if (pattern[index + 1] === "/") {
          index += 1;
          expression += "(?:.*/)?";
        } else {
          expression += ".*";
        }
      } else {
        expression += "[^/]*";
      }
    } else if (character === "?") {
      expression += "[^/]";
    } else {
      expression += character.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
    }
  }
  return new RegExp(`${expression}$`);
}

function matchesGlobList(patternList, relativePath) {
  return patternList
    .flatMap((pattern) => expandBraces(pattern.trim()))
    .filter(Boolean)
    .some((pattern) => globToRegExp(pattern).test(relativePath));
}

function parseGlobList(value) {
  const raw = Array.isArray(value) ? value.join(",") : String(value ?? "");
  const body = raw.replace(/^\{|\}$/g, "");
  const patterns = [];
  let current = "";
  let braceDepth = 0;
  for (const character of body) {
    if (character === "{") braceDepth += 1;
    if (character === "}") braceDepth -= 1;
    if (character === "," && braceDepth === 0) {
      if (current.trim()) patterns.push(current.trim());
      current = "";
    } else {
      current += character;
    }
  }
  if (current.trim()) patterns.push(current.trim());
  return patterns;
}

function isBundledByVercel(relativePath) {
  const normalized = normalize(relativePath).split(sep).join("/");
  if (/^data\/[^/]+\.json$/.test(normalized)) return true;
  if (/^data\/cities\/[^/]+\/(boundary|context|guides|metadata|sources)\//.test(normalized)) return true;
  if (/^data\/cities\/[^/]+\/overlays\/.+\/action_readiness[^/]*\.geojson$/.test(normalized)) return true;
  if (/^data\/cities\/[^/]+\/overlays\/.+\/cooling_access\.geojson$/.test(normalized)) return true;
  return /^docs\/.+\.md$/.test(normalized);
}

const catalog = readJson(join(dataRoot, "city_catalog.json"));
const experience = readJson(join(dataRoot, "city_experience_catalog.json"));
const artifactCatalog = readJson(join(dataRoot, "artifact_catalog.json"));
const vercel = readJson(join(root, "vercel.json"));
const includeFiles = String(vercel.functions?.["api/main.py"]?.includeFiles ?? "");
const excludeFiles = String(vercel.functions?.["api/main.py"]?.excludeFiles ?? "");
const includePatterns = parseGlobList(vercel.functions?.["api/main.py"]?.includeFiles);
const excludePatterns = parseGlobList(vercel.functions?.["api/main.py"]?.excludeFiles);
if (includeFiles.length > 256) {
  throw new Error(`vercel.json api/main.py includeFiles is ${includeFiles.length} characters; Vercel allows at most 256.`);
}
if (excludeFiles.length > 256) {
  throw new Error(`vercel.json api/main.py excludeFiles is ${excludeFiles.length} characters; Vercel allows at most 256.`);
}
for (const requiredToken of ["data/*.json", "boundary", "metadata", "docs/**/*.md"]) {
  if (!includeFiles.includes(requiredToken)) {
    throw new Error(`vercel.json api/main.py includeFiles is missing required coverage token: ${requiredToken}`);
  }
}
for (const requiredToken of [
  "data/cities/**/thermal/**",
  "data/cities/**/overlays/**",
]) {
  if (!excludeFiles.includes(requiredToken)) {
    throw new Error(`vercel.json api/main.py excludeFiles is missing required large-data exclusion: ${requiredToken}`);
  }
}
const artifactById = new Map(
  [...(artifactCatalog.global ?? []), ...Object.values(artifactCatalog.cities ?? {}).flat()]
    .map((artifact) => [artifact.id, artifact.relativePath]),
);
// The scenario allocator uses this compact catalog when full GeoJSON is
// intentionally excluded from the Python function. Keep it explicit instead
// of relying only on the broad data/*.json glob; this catches a deployment
// config drift before Vercel builds an incomplete function bundle.
const required = new Set([
  "data/city_catalog.json",
  "data/city_experience_catalog.json",
  "data/artifact_catalog.json",
  "data/scenario_spatial_catalog.json",
]);
const staticRequired = new Set();

for (const city of catalog.cities ?? []) {
  const manifestPath = join(root, "data", "cities", city.id, "metadata", "map_layers.json");
  if (!existsSync(manifestPath)) continue;
  const manifest = readJson(manifestPath);
  addPath(required, manifest.boundary);
  addPath(required, manifest.thermalMetadata);
  const layers = Array.isArray(manifest.layers) ? manifest.layers : Object.values(manifest.layers ?? {});
  for (const layer of layers) {
    if (typeof layer === "string") addPath(staticRequired, layer);
    else if (layer && typeof layer.path === "string" && layer.path.startsWith("data/")) addPath(staticRequired, layer.path);
  }
}

for (const pkg of experience.packages ?? []) {
  for (const artifactId of pkg.artifactIds ?? []) {
    const path = artifactById.get(artifactId);
    if (!path) throw new Error(`Package ${pkg.id} references unregistered artifact ${artifactId}.`);
    // The artifact catalog is a provenance/experience registry, not a
    // deployment manifest. A package can intentionally reference source
    // rasters, historical overlays, or other files that are not shipped by
    // either Vercel delivery path. Only promote an artifact to the Lambda
    // contract when the Vercel include rules actually bundle it. Browser
    // assets are validated separately from the canonical map manifests and
    // the post-staging static-output validator below.
    if (matchesGlobList(includePatterns, path)
      && !matchesGlobList(excludePatterns, path)
      && isBundledByVercel(path)) {
      addPath(required, path);
    }
  }
}

const missing = [];
const unbundled = [];
const untracked = [];
const excluded = [];
let gitAvailable = true;
for (const relativePath of [...required, ...staticRequired]) {
  const absolutePath = join(root, relativePath);
  if (!existsSync(absolutePath)) missing.push(relativePath);
  if (required.has(relativePath)) {
    // A runtime asset must be matched by the actual Vercel include glob and
    // must not be removed by the function's exclude glob. Textual token
    // checks alone cannot catch brace or wildcard mistakes.
    if (!matchesGlobList(includePatterns, relativePath) || !isBundledByVercel(relativePath)) unbundled.push(relativePath);
    if (matchesGlobList(excludePatterns, relativePath)) excluded.push(relativePath);
  }
  if (gitAvailable) {
    try {
      execFileSync("git", ["ls-files", "--error-unmatch", "--", relativePath], { cwd: root, stdio: "ignore" });
    } catch (error) {
      if (error?.status === 128) gitAvailable = false;
      else untracked.push(relativePath);
    }
  }
}

// Keep a large-data city onboarding from silently turning the Python function
// into a multi-hundred-megabyte Lambda. Static map layers and thermal arrays
// have their own immutable delivery path; only compact runtime metadata and
// contract files belong in this function bundle. The browser loads registered
// GeoJSON layers from the PWA asset tree.
const runtimeDataBytes = [...required]
  .map((relativePath) => join(root, relativePath))
  .filter((absolutePath) => existsSync(absolutePath))
  .reduce((total, absolutePath) => total + readFileSync(absolutePath).byteLength, 0);
const RUNTIME_DATA_BUDGET_BYTES = 300 * 1024 * 1024;
if (runtimeDataBytes > RUNTIME_DATA_BUDGET_BYTES) {
  throw new Error(`Vercel runtime data budget exceeded: ${(runtimeDataBytes / 1024 / 1024).toFixed(1)} MB > 300 MB.`);
}

if (missing.length || unbundled.length || untracked.length || excluded.length) {
  const lines = ["Vercel runtime asset validation failed."];
  if (missing.length) lines.push(`Missing files:\n- ${missing.join("\n- ")}`);
  if (unbundled.length) lines.push(`Paths outside vercel.json includeFiles:\n- ${unbundled.join("\n- ")}`);
  if (untracked.length) lines.push(`Referenced files are not tracked by Git:\n- ${untracked.join("\n- ")}`);
  if (excluded.length) lines.push(`Runtime files are excluded by vercel.json:\n- ${excluded.join("\n- ")}`);
  throw new Error(lines.join("\n"));
}

console.log(`Validated ${required.size} Vercel runtime asset references.`);
