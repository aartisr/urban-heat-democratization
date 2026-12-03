import { createHash } from "node:crypto";
import { access, copyFile, mkdir, readFile, readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = fileURLToPath(new URL("..", import.meta.url));
const requiredAssets = [
  "public/pwa-192x192.png",
  "public/pwa-512x512.png",
  "public/pwa-maskable-512x512.png",
  "public/apple-touch-icon.png",
  "public/favicon.svg",
  "public/site.webmanifest",
  "public/offline.html",
  "public/journal/urban-heat-democratization.pdf",
  "public/journal/urban-heat-democratization.md",
];
const sourceRoots = ["src", "index.html", ...requiredAssets];

async function stageCityOverlayAssets() {
  const dataRoot = join(webRoot, "..", "data");
  const catalog = JSON.parse(await readFile(join(dataRoot, "city_catalog.json"), "utf-8"));
  for (const city of catalog.cities ?? []) {
    const manifestPath = join(dataRoot, "cities", city.id, "metadata", "map_layers.json");
    let manifest;
    try {
      manifest = JSON.parse(await readFile(manifestPath, "utf-8"));
    } catch {
      continue;
    }
    const relativePaths = new Set([
      manifest.boundary,
      ...Object.values(manifest.layers ?? {}),
    ]);
    for (const relativePath of relativePaths) {
      if (typeof relativePath !== "string" || !relativePath.startsWith(`data/cities/${city.id}/`)) continue;
      const source = join(webRoot, "..", relativePath);
      const relativeCityPath = relativePath.slice(`data/cities/${city.id}/`.length);
      const target = join(webRoot, "public", "city-data", city.id, relativeCityPath);
      await mkdir(join(target, ".."), { recursive: true });
      await copyFile(source, target);
    }
  }
}

await stageCityOverlayAssets();

for (const asset of requiredAssets) {
  await access(join(webRoot, asset));
}

async function collectFiles(target) {
  const fullPath = join(webRoot, target);
  const entries = await readdir(fullPath, { withFileTypes: true }).catch(() => null);
  if (!entries) return [fullPath];
  return (await Promise.all(entries.map(async (entry) => entry.isDirectory()
    ? collectFiles(relative(webRoot, join(fullPath, entry.name)))
    : [join(fullPath, entry.name)]))).flat();
}

const files = (await Promise.all(sourceRoots.map(collectFiles))).flat().sort();
const version = createHash("sha256");
for (const file of files) version.update(await readFile(file));
const buildId = version.digest("hex").slice(0, 12);

console.log(`Verified PWA icons, monograph, and VitePWA fingerprint (${buildId}).`);
