import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const dataRoot = join(root, "data");
const outputRoot = join(root, "web", "dist", "city-data");
const catalog = JSON.parse(readFileSync(join(dataRoot, "city_catalog.json"), "utf8"));
const missing = [];

function addRequired(cityId, relativePath, label) {
  if (typeof relativePath !== "string" || !relativePath.startsWith(`data/cities/${cityId}/`)) return;
  const cityRelativePath = relativePath.slice(`data/cities/${cityId}/`.length);
  if (!existsSync(join(outputRoot, cityId, cityRelativePath))) missing.push(`${label}: ${relativePath}`);
}

for (const city of catalog.cities ?? []) {
  if (!city || typeof city.id !== "string") continue;
  const cityId = city.id;
  const manifestPath = join(dataRoot, "cities", cityId, "metadata", "map_layers.json");
  if (!existsSync(manifestPath)) continue;
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  addRequired(cityId, manifest.boundary, `${cityId} boundary`);
  for (const [role, layer] of Object.entries(manifest.layers ?? {})) {
    addRequired(cityId, typeof layer === "string" ? layer : layer?.path, `${cityId} ${role}`);
  }
}

if (missing.length) {
  throw new Error(`Static city asset output is incomplete. Missing files:\n- ${missing.join("\n- ")}`);
}

console.log("Validated static city output for all registered map manifests.");
