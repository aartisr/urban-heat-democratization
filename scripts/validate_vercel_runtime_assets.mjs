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

function isBundledByVercel(relativePath) {
  const normalized = normalize(relativePath).split(sep).join("/");
  if (/^data\/[^/]+\.json$/.test(normalized)) return true;
  if (/^data\/cities\/[^/]+\/(boundary|context|guides|metadata|sources)\//.test(normalized)) return true;
  if (/^data\/cities\/[^/]+\/overlays\//.test(normalized)) return true;
  if (/^data\/cities\/[^/]+\/thermal\/.+\.(json|npy)$/.test(normalized)) return true;
  return /^docs\/.+\.md$/.test(normalized);
}

const catalog = readJson(join(dataRoot, "city_catalog.json"));
const experience = readJson(join(dataRoot, "city_experience_catalog.json"));
const artifactCatalog = readJson(join(dataRoot, "artifact_catalog.json"));
const vercel = readJson(join(root, "vercel.json"));
const includeFiles = String(vercel.functions?.["api/main.py"]?.includeFiles ?? "");
if (includeFiles.length > 256) {
  throw new Error(`vercel.json api/main.py includeFiles is ${includeFiles.length} characters; Vercel allows at most 256.`);
}
for (const requiredToken of ["data/*.json", "boundary", "metadata", "overlays", "thermal", "docs/**/*.md"]) {
  if (!includeFiles.includes(requiredToken)) {
    throw new Error(`vercel.json api/main.py includeFiles is missing required coverage token: ${requiredToken}`);
  }
}
const artifactById = new Map(
  [...(artifactCatalog.global ?? []), ...Object.values(artifactCatalog.cities ?? {}).flat()]
    .map((artifact) => [artifact.id, artifact.relativePath]),
);
const required = new Set(["data/city_catalog.json", "data/city_experience_catalog.json", "data/artifact_catalog.json"]);

for (const city of catalog.cities ?? []) {
  const manifestPath = join(root, "data", "cities", city.id, "metadata", "map_layers.json");
  if (!existsSync(manifestPath)) continue;
  const manifest = readJson(manifestPath);
  addPath(required, manifest.boundary);
  addPath(required, manifest.thermalMetadata);
  const layers = Array.isArray(manifest.layers) ? manifest.layers : Object.values(manifest.layers ?? {});
  for (const layer of layers) {
    if (typeof layer === "string") addPath(required, layer);
    else if (layer && typeof layer.path === "string" && layer.path.startsWith("data/")) addPath(required, layer.path);
  }
}

for (const pkg of experience.packages ?? []) {
  for (const artifactId of pkg.artifactIds ?? []) {
    const path = artifactById.get(artifactId);
    if (!path) throw new Error(`Package ${pkg.id} references unregistered artifact ${artifactId}.`);
    addPath(required, path);
  }
}

const missing = [];
const unbundled = [];
const untracked = [];
let gitAvailable = true;
for (const relativePath of required) {
  const absolutePath = join(root, relativePath);
  if (!existsSync(absolutePath)) missing.push(relativePath);
  if (!isBundledByVercel(relativePath)) unbundled.push(relativePath);
  if (gitAvailable) {
    try {
      execFileSync("git", ["ls-files", "--error-unmatch", "--", relativePath], { cwd: root, stdio: "ignore" });
    } catch (error) {
      if (error?.status === 128) gitAvailable = false;
      else untracked.push(relativePath);
    }
  }
}

if (missing.length || unbundled.length || untracked.length) {
  const lines = ["Vercel runtime asset validation failed."];
  if (missing.length) lines.push(`Missing files:\n- ${missing.join("\n- ")}`);
  if (unbundled.length) lines.push(`Paths outside vercel.json includeFiles:\n- ${unbundled.join("\n- ")}`);
  if (untracked.length) lines.push(`Referenced files are not tracked by Git:\n- ${untracked.join("\n- ")}`);
  throw new Error(lines.join("\n"));
}

console.log(`Validated ${required.size} Vercel runtime asset references.`);
