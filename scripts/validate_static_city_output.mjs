import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const dataRoot = join(root, "data");
const outputRoot = join(root, "web", "dist", "city-data");
const catalog = JSON.parse(readFileSync(join(dataRoot, "city_catalog.json"), "utf8"));
const scenarioCatalogPath = join(dataRoot, "scenario_spatial_catalog.json");
const scenarioCatalog = existsSync(scenarioCatalogPath)
  ? JSON.parse(readFileSync(scenarioCatalogPath, "utf8"))
  : { cities: {} };
const missing = [];
const invalid = [];

function validateScenarioCatalog() {
  if (scenarioCatalog?.schemaVersion !== 1 || scenarioCatalog?.contractVersion !== "scenario-spatial/1") {
    invalid.push("scenario spatial catalog: missing or unsupported contract version");
    return;
  }
  const stagedPath = join(root, "web", "public", "scenario-spatial-catalog.json");
  if (!existsSync(stagedPath)) {
    missing.push("scenario spatial catalog: web/public/scenario-spatial-catalog.json");
    return;
  }
  try {
    const staged = JSON.parse(readFileSync(stagedPath, "utf8"));
    if (JSON.stringify(staged) !== JSON.stringify(scenarioCatalog)) {
      invalid.push("scenario spatial catalog: staged browser catalog differs from canonical catalog");
    }
  } catch {
    invalid.push("scenario spatial catalog: staged browser catalog is invalid JSON");
  }
  for (const [cityId, city] of Object.entries(scenarioCatalog.cities ?? {})) {
    const targets = city?.targets;
    if (!Array.isArray(targets) || targets.length === 0 || targets.length > 256) {
      invalid.push(`${cityId} scenario catalog: target count must be between 1 and 256`);
      continue;
    }
    const ids = new Set();
    for (const target of targets) {
      if (!target || typeof target.target_id !== "string" || !target.target_id.startsWith(`${cityId}:`)) invalid.push(`${cityId} scenario catalog: target is not city-scoped`);
      if (ids.has(target?.target_id)) invalid.push(`${cityId} scenario catalog: duplicate target ID`);
      ids.add(target?.target_id);
      if (!Array.isArray(target?.geometry_bounds) || target.geometry_bounds.length !== 4) invalid.push(`${cityId} scenario catalog: target is missing bounds`);
    }
    if (!targets.some((target) => Number(target?.cheeger_priority ?? 0) > 0)) invalid.push(`${cityId} scenario catalog: no Cheeger-governed target survived packaging`);
  }
}

validateScenarioCatalog();

function validCoordinate(value) {
  return Array.isArray(value)
    && value.length >= 2
    && Number.isFinite(value[0])
    && Number.isFinite(value[1])
    && value[0] >= -180 && value[0] <= 180
    && value[1] >= -90 && value[1] <= 90;
}

function validateRing(ring, label) {
  if (!Array.isArray(ring) || ring.length < 4 || !ring.every(validCoordinate)) {
    invalid.push(`${label}: polygon ring must contain at least four valid coordinates`);
    return;
  }
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    invalid.push(`${label}: polygon ring is not closed`);
  }
}

function validateBoundaryGeometry(geometry, label) {
  if (!geometry || typeof geometry !== "object") {
    invalid.push(`${label}: missing geometry`);
    return;
  }
  if (geometry.type === "Polygon") {
    (geometry.coordinates ?? []).forEach((ring, index) => validateRing(ring, `${label} ring ${index}`));
  } else if (geometry.type === "MultiPolygon") {
    (geometry.coordinates ?? []).forEach((polygon, polygonIndex) => {
      (polygon ?? []).forEach((ring, ringIndex) => validateRing(ring, `${label} polygon ${polygonIndex} ring ${ringIndex}`));
    });
  } else {
    invalid.push(`${label}: expected Polygon or MultiPolygon, got ${String(geometry.type)}`);
  }
}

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
  if (typeof manifest.boundary === "string" && manifest.boundary.startsWith(`data/cities/${cityId}/`)) {
    const boundaryPath = join(root, manifest.boundary);
    if (existsSync(boundaryPath)) {
      const boundary = JSON.parse(readFileSync(boundaryPath, "utf8"));
      if (boundary?.type !== "FeatureCollection" || !Array.isArray(boundary.features)) {
        invalid.push(`${cityId} boundary: expected a GeoJSON FeatureCollection`);
      } else {
        boundary.features.forEach((feature, index) => validateBoundaryGeometry(feature?.geometry, `${cityId} boundary feature ${index}`));
      }
    }
  }
  for (const [role, layer] of Object.entries(manifest.layers ?? {})) {
    addRequired(cityId, typeof layer === "string" ? layer : layer?.path, `${cityId} ${role}`);
  }
  // Validate the emitted browser manifest as well as the source manifest. The
  // browser manifest is normalized from the artifact catalog during a clean
  // build, so checking only source declarations would miss a broken rewrite
  // or a cross-city asset reference.
  const stagedManifestPath = join(outputRoot, cityId, "metadata", "map_layers.json");
  if (existsSync(stagedManifestPath)) {
    try {
      const stagedManifest = JSON.parse(readFileSync(stagedManifestPath, "utf8"));
      if (stagedManifest?.cityId !== cityId) {
        invalid.push(`${cityId} staged manifest: cityId does not match its directory`);
      }
      for (const [role, layer] of Object.entries(stagedManifest?.layers ?? {})) {
        const relativePath = typeof layer === "string" ? layer : layer?.path;
        if (typeof relativePath !== "string" || !relativePath.startsWith(`data/cities/${cityId}/`)) {
          invalid.push(`${cityId} staged ${role}: path is not city-scoped`);
          continue;
        }
        addRequired(cityId, relativePath, `${cityId} staged ${role}`);
      }
    } catch {
      invalid.push(`${cityId} staged manifest: invalid JSON`);
    }
  }
  // Every bundled city with a static scenario preview must ship the derived
  // action-readiness surface used to match scenario target bounds to exact
  // browser grid cells. This catches clean-deployment omissions where a
  // locally leftover generated file masked a missing build-time derivation.
  if (city.bundled && scenarioCatalog.cities?.[cityId]?.defaultScenario) {
    const actionPath = join(outputRoot, cityId, "overlays", "generated", "action_readiness.geojson");
    if (!existsSync(actionPath)) {
      missing.push(`${cityId} generated action-readiness layer: city-data/${cityId}/overlays/generated/action_readiness.geojson`);
    }
  }
  // Thermal display geometry is generated from the registered raster source
  // metadata and is the browser-side counterpart of the API's bounded
  // thermalSources contract. Validate both the manifest and every referenced
  // GeoJSON so a clean deployment cannot silently render an empty evidence tab.
  const thermalManifestPath = join(outputRoot, cityId, "metadata", "thermal_display_manifest.json");
  if (existsSync(thermalManifestPath)) {
    try {
      const thermalManifest = JSON.parse(readFileSync(thermalManifestPath, "utf8"));
      if (thermalManifest?.cityId !== cityId || !Array.isArray(thermalManifest?.sources)) {
        invalid.push(`${cityId} thermal display manifest: invalid city or sources`);
      }
      for (const source of thermalManifest?.sources ?? []) {
        for (const field of ["surfacePath", "corridorPath"]) {
          const relativePath = source?.[field];
          if (typeof relativePath !== "string" || !relativePath.startsWith(`data/cities/${cityId}/`)) {
            invalid.push(`${cityId} thermal ${field}: path is not city-scoped`);
            continue;
          }
          addRequired(cityId, relativePath, `${cityId} thermal ${field}`);
          const geojsonPath = join(root, relativePath);
          if (existsSync(geojsonPath)) {
            const geojson = JSON.parse(readFileSync(geojsonPath, "utf8"));
            if (geojson?.type !== "FeatureCollection" || !Array.isArray(geojson.features)) {
              invalid.push(`${cityId} thermal ${field}: expected a GeoJSON FeatureCollection`);
            }
          }
        }
      }
    } catch {
      invalid.push(`${cityId} thermal display manifest: invalid JSON`);
    }
  }
}

if (missing.length) {
  throw new Error(`Static city asset output is incomplete. Missing files:\n- ${missing.join("\n- ")}`);
}
if (invalid.length) {
  throw new Error(`Static city geometry contract is invalid.\n- ${invalid.join("\n- ")}`);
}

console.log("Validated static city output for all registered map manifests.");
