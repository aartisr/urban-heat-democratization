import { createHash } from "node:crypto";
import { access, copyFile, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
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
  "public/city-catalog.json",
  "public/journal/urban-heat-democratization.pdf",
  "public/journal/urban-heat-democratization.md",
];
const sourceRoots = ["src", "index.html", ...requiredAssets];

async function stageCityOverlayAssets() {
  const dataRoot = join(webRoot, "..", "data");
  const catalog = JSON.parse(await readFile(join(dataRoot, "city_catalog.json"), "utf-8"));
  // Keep the browser's directory fallback generated from the same canonical
  // catalog that drives the API. This is a resilience asset, not a second
  // manually maintained registry.
  await writeFile(
    join(webRoot, "public", "city-catalog.json"),
    `${JSON.stringify({ version: catalog.version ?? 1, cities: catalog.cities ?? [] }, null, 2)}\n`,
  );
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

    const graphPath = manifest.layers?.graphCoolingAccess;
    const coolingPath = manifest.layers?.coolingAccess;
    const explicitActionPath = manifest.layers?.actionReadiness;
    // A registered action-readiness artifact is authoritative. Never create a
    // derived replacement beside it, because stale generated files can make
    // local development render a different geography than deployment.
    const generatedActionTarget = join(webRoot, "public", "city-data", city.id, "overlays", "generated", "action_readiness.geojson");
    if (explicitActionPath) {
      await rm(generatedActionTarget, { force: true });
    } else if (typeof graphPath === "string" && typeof coolingPath === "string") {
      const graph = JSON.parse(await readFile(join(webRoot, "..", graphPath), "utf-8"));
      const cooling = JSON.parse(await readFile(join(webRoot, "..", coolingPath), "utf-8"));
      const graphFeatures = graph.features ?? [];
      const coolingFeatures = cooling.features ?? [];
      const temperatures = graphFeatures.map((feature) => Number(feature.properties?.temperatureC)).filter(Number.isFinite);
      if (graphFeatures.length && graphFeatures.length === coolingFeatures.length && temperatures.length) {
        const minimum = Math.min(...temperatures);
        const span = Math.max(1e-6, Math.max(...temperatures) - minimum);
        const features = graphFeatures.map((feature, index) => {
          const coolingProperties = coolingFeatures[index]?.properties ?? {};
          const temperatureC = Number(feature.properties?.temperatureC);
          const coolingAccessScore = Number(coolingProperties.coolingAccessScore ?? coolingProperties.cooling_access_score ?? 0);
          const heatNeed = ((temperatureC - minimum) / span) * 100;
          const signal = Math.max(0, Math.min(100, 0.6 * heatNeed + 0.4 * (100 - coolingAccessScore)));
          return {
            ...feature,
            id: `action-readiness-${index}`,
            properties: {
              ...feature.properties,
              overlayType: "action_readiness",
              truthStatus: "derived",
              street_intervention_signal: Number(signal.toFixed(2)),
              temperatureC,
              coolingAccessScore,
              derivationMethod: "0.6 normalized temperature need + 0.4 cooling-access constraint",
            },
          };
        });
        const target = generatedActionTarget;
        await mkdir(join(target, ".."), { recursive: true });
        await writeFile(target, JSON.stringify({ type: "FeatureCollection", features }));
      }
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
