import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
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
  const artifactCatalog = JSON.parse(await readFile(join(dataRoot, "artifact_catalog.json"), "utf-8").catch(() => "{}"));
  // Keep the browser's directory fallback generated from the same canonical
  // catalog that drives the API. This is a resilience asset, not a second
  // manually maintained registry.
  const catalogCities = (catalog.cities ?? []).map((city) => {
    const manifestPath = join(dataRoot, "cities", city.id, "metadata", "map_layers.json");
    let manifest = null;
    try {
      manifest = JSON.parse(readFileSync(manifestPath, "utf-8"));
    } catch {
      // The generated fallback remains upload-first when no manifest exists.
    }
    const candidateLayerAvailable = Boolean(!city.bundled && manifest?.reviewOnly && Object.values(manifest.layers ?? {}).some((relativePath) => {
      if (typeof relativePath !== "string" || !relativePath.startsWith("data/")) return false;
      return existsSync(join(webRoot, "..", relativePath));
    }));
    return {
      ...city,
      releaseStage: city.bundled ? "bundled" : candidateLayerAvailable ? "validated_review" : "upload_first",
      reviewCandidateAvailable: candidateLayerAvailable,
    };
  });
  await writeFile(
    join(webRoot, "public", "city-catalog.json"),
    `${JSON.stringify({ version: catalog.version ?? 1, cities: catalogCities }, null, 2)}\n`,
  );
  // The API and atlas share this generated compact scenario contract. It is
  // intentionally separate from the full GeoJSON so a deployed browser can
  // render a truthful spatial preview when the compute endpoint is degraded.
  await copyFile(join(dataRoot, "scenario_spatial_catalog.json"), join(webRoot, "public", "scenario-spatial-catalog.json"));
  for (const city of catalog.cities ?? []) {
    const manifestPath = join(dataRoot, "cities", city.id, "metadata", "map_layers.json");
    let manifest;
    try {
      manifest = JSON.parse(await readFile(manifestPath, "utf-8"));
    } catch {
      // Upload-first and review-only cities may not have a release manifest.
      // Their registered artifacts below still need to be staged.
      manifest = { layers: {} };
    }
    // Copy the manifest itself so the browser can reconstruct a bounded map
    // directly from immutable city assets when the API function is degraded.
    try {
      const manifestTarget = join(webRoot, "public", "city-data", city.id, "metadata", "map_layers.json");
      await mkdir(join(manifestTarget, ".."), { recursive: true });
      await copyFile(manifestPath, manifestTarget);
    } catch {
      // The API remains authoritative for cities without a manifest.
    }
    // Thermal display exports are canonical release inputs under data/cities.
    // Copy the bounded GeoJSON and its manifest into the browser package;
    // never require NumPy or raw rasters in the Vercel build image.
    const thermalDisplaySource = join(dataRoot, "cities", city.id, "metadata", "thermal_display_manifest.json");
    if (existsSync(thermalDisplaySource)) {
      const thermalDisplayTarget = join(webRoot, "public", "city-data", city.id, "metadata", "thermal_display_manifest.json");
      const thermalDisplay = JSON.parse(readFileSync(thermalDisplaySource, "utf-8"));
      await mkdir(join(thermalDisplayTarget, ".."), { recursive: true });
      await copyFile(thermalDisplaySource, thermalDisplayTarget);
      for (const source of thermalDisplay.sources ?? []) {
        for (const key of ["surfacePath", "corridorPath"]) {
          const relativePath = source?.[key];
          if (typeof relativePath !== "string" || !relativePath.startsWith(`data/cities/${city.id}/`)) continue;
          const sourceFile = join(webRoot, "..", relativePath);
          const targetFile = join(webRoot, "public", "city-data", city.id, relativePath.slice(`data/cities/${city.id}/`.length));
          await mkdir(join(targetFile, ".."), { recursive: true });
          await copyFile(sourceFile, targetFile);
        }
      }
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

    // Candidate/review packages do not have a release manifest by design.
    // Stage their registered GeoJSON artifacts from the canonical artifact
    // catalog so local development and deployment expose the same lazy-load
    // URLs without adding city-specific copy rules.
    const catalogArtifacts = [
      ...(Array.isArray(artifactCatalog.cities?.[city.id]) ? artifactCatalog.cities[city.id] : []),
    ];
    const catalogGeojsonPaths = manifest.reviewOnly === true ? [] : catalogArtifacts
      .filter((artifact) => artifact?.kind === "geojson" && typeof artifact.relativePath === "string")
      .map((artifact) => artifact.relativePath)
      .filter((relativePath) => relativePath.startsWith(`data/cities/${city.id}/`));
    const catalogPathMatching = (patterns) => {
      // Pattern order is semantic priority. Prefer a specific Cheeger or
      // action export over a generic graph grid regardless of catalog order.
      for (const pattern of patterns) {
        const match = catalogGeojsonPaths.find((relativePath) => relativePath.toLowerCase().includes(pattern));
        if (match) return match;
      }
      return undefined;
    };
    // The graph-cooling surface is optional. A registered Cheeger/cooling
    // pair is also sufficient for the shared derived action-readiness
    // contract, so use Cheeger as the generic temperature source fallback.
    const graphPath = manifest.layers?.graphCoolingAccess
      ?? manifest.layers?.cheeger
      ?? catalogPathMatching(["/graph_cells.geojson", "/heatmap_candidate.geojson", "/cheeger_bottleneck.geojson", "/cheeger_candidate.geojson"]);
    const coolingPath = manifest.layers?.coolingAccess
      ?? catalogPathMatching(["/cooling_access.geojson", "/cooling_candidate.geojson"]);
    const explicitActionPath = manifest.layers?.actionReadiness
      ?? catalogPathMatching(["/action_readiness_candidate.geojson", "/action_readiness.geojson"]);
    const cheegerPath = catalogPathMatching(["/cheeger_bottleneck.geojson", "/cheeger_candidate.geojson", "/graph_cells.geojson"]);
    const observedHeatPath = catalogPathMatching(["/heatmap_candidate.geojson", "/observed_heat.geojson"]);
    const fiedlerPath = catalogPathMatching(["/fiedler_partition_candidate.geojson", "/fiedler_partition.geojson"]);

    // The artifact catalog is a provenance index, not a deployment manifest.
    // Copy only the small set of paths selected by the canonical layer
    // resolver. Copying every historical candidate duplicated hundreds of MB
    // of GeoJSON into every Vercel deployment while the atlas could never
    // render those unreferenced files.
    const selectedCatalogPaths = new Set([
      graphPath,
      coolingPath,
      explicitActionPath,
      cheegerPath,
      observedHeatPath,
      fiedlerPath,
    ].filter((value) => typeof value === "string" && value.startsWith(`data/cities/${city.id}/`)));
    for (const relativePath of selectedCatalogPaths) {
      const source = join(webRoot, "..", relativePath);
      const target = join(webRoot, "public", "city-data", city.id, relativePath.slice(`data/cities/${city.id}/`.length));
      try {
        await access(source);
        await mkdir(join(target, ".."), { recursive: true });
        await copyFile(source, target);
      } catch {
        // The API remains authoritative about availability; do not create a
        // misleading static asset when a catalog entry is incomplete.
      }
    }
    let explicitActionValid = false;
    if (typeof explicitActionPath === "string") {
      try {
        const explicitAction = JSON.parse(await readFile(join(webRoot, "..", explicitActionPath), "utf-8"));
        explicitActionValid = (explicitAction.features ?? []).length > 0
          && (explicitAction.features ?? []).every((feature) => (
            typeof feature.properties?.street_intervention_signal === "number"
            && typeof feature.properties?.overlayType === "string"
            && feature.properties.overlayType.includes("action_readiness")
          ));
      } catch {
        explicitActionValid = false;
      }
    }
    // A manifest path is not authoritative by itself. Invalid legacy paths
    // must not suppress a valid derived asset or be copied as action geography.
    const generatedActionTarget = join(webRoot, "public", "city-data", city.id, "overlays", "generated", "action_readiness.geojson");
    if (explicitActionValid) {
      // Normalize reviewed action candidates to the same immutable browser
      // contract used by derived action surfaces. The UI must never need to
      // know whether a city supplied an explicit candidate or required a
      // build-time derivation.
      const explicitAction = JSON.parse(await readFile(join(webRoot, "..", explicitActionPath), "utf-8"));
      await mkdir(join(generatedActionTarget, ".."), { recursive: true });
      await writeFile(generatedActionTarget, JSON.stringify(explicitAction));
    } else if (typeof graphPath === "string" && typeof coolingPath === "string") {
      const graph = JSON.parse(await readFile(join(webRoot, "..", graphPath), "utf-8"));
      const cooling = JSON.parse(await readFile(join(webRoot, "..", coolingPath), "utf-8"));
      const graphFeatures = graph.features ?? [];
      const coolingFeatures = cooling.features ?? [];
      const temperatures = graphFeatures.map((feature) => Number(feature.properties?.temperatureC)).filter(Number.isFinite);
      const sourceFeatures = graphFeatures.length && graphFeatures.length === coolingFeatures.length
        ? graphFeatures
        : coolingFeatures;
      const pairedCoolingFeatures = graphFeatures.length && graphFeatures.length === coolingFeatures.length
        ? coolingFeatures
        : coolingFeatures;
      const sourceTemperatures = sourceFeatures.map((feature) => Number(feature.properties?.temperatureC)).filter(Number.isFinite);
      if (sourceFeatures.length && sourceFeatures.length === pairedCoolingFeatures.length && sourceTemperatures.length === sourceFeatures.length) {
        const minimum = Math.min(...sourceTemperatures);
        const span = Math.max(1e-6, Math.max(...sourceTemperatures) - minimum);
        const features = sourceFeatures.map((feature, index) => {
          const coolingProperties = pairedCoolingFeatures[index]?.properties ?? {};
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

    // Emit the browser-facing manifest from the same resolved catalog paths
    // used above. Source manifests may intentionally leave `layers` empty
    // while the canonical artifact catalog registers promoted or review-scoped
    // GeoJSON. A clean deployment must not force the browser to rediscover
    // those paths differently from the API or build process.
    const normalizedLayers = { ...(manifest.layers ?? {}) };
    const setLayerIfMissing = (key, value) => {
      if (!normalizedLayers[key] && typeof value === "string") normalizedLayers[key] = value;
    };
    setLayerIfMissing("cheeger", cheegerPath);
    setLayerIfMissing("coolingAccess", coolingPath);
    setLayerIfMissing("observedHeat", observedHeatPath);
    setLayerIfMissing("fiedlerPartition", fiedlerPath);
    if (explicitActionValid) setLayerIfMissing("actionReadiness", explicitActionPath);
    else if (existsSync(generatedActionTarget)) setLayerIfMissing("actionReadiness", `data/cities/${city.id}/overlays/generated/action_readiness.geojson`);
    setLayerIfMissing("graphCoolingAccess", graphPath);
    const thermalDisplayManifestPath = join(webRoot, "public", "city-data", city.id, "metadata", "thermal_display_manifest.json");
    try {
      const manifestTarget = join(webRoot, "public", "city-data", city.id, "metadata", "map_layers.json");
      await mkdir(join(manifestTarget, ".."), { recursive: true });
      await writeFile(manifestTarget, `${JSON.stringify({
        ...manifest,
        layers: normalizedLayers,
        ...(existsSync(thermalDisplayManifestPath)
          ? { thermalDisplayManifest: `data/cities/${city.id}/metadata/thermal_display_manifest.json` }
          : {}),
      }, null, 2)}\n`);
    } catch {
      // A missing browser manifest is still handled by the API fallback; do
      // not make an optional static optimization block the full build.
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
