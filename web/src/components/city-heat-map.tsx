import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import type { FilterSpecification, GeoJSONSource, Map as MapLibreMap, MapGeoJSONFeature, MapMouseEvent, Popup as MapLibrePopup } from "maplibre-gl";

import { disableCityLiveThermal, enableCityLiveThermal, previewWhatIfScenario, refreshCityLiveThermal } from "../lib/api";
import { deriveCityMapDefaultExperience } from "../lib/city-map-defaults";
import { ATLAS_DEFAULT_SCENARIO_SELECTION, buildScenarioActionMarkers, buildScenarioInterventionGrid, scenarioSpatialActionCount } from "../features/scenario-map-comparison/domain/scenario-grid";
import { isFundedScenarioAction } from "../features/scenario-map-comparison/domain/allocation";
import { loadMapLibre } from "../lib/load-maplibre";
import type { CityMapData, CityMapOverlay, GeoJsonFeature, GeoJsonFeatureCollection, PlanningMode, ScenarioAction, ScenarioRecord } from "../lib/types";
import { useAppShellLayout } from "../router";

type CityHeatMapProps = {
  data: CityMapData;
  scenarios?: ScenarioRecord[];
  onMapRefresh: () => void;
};

type OverlayLayer = "heat" | "cooling";
type SeverityFilter = "all" | "high" | "medium" | "low";
type ControlDeckTab = "spectral" | "thermal" | "actions" | "context";
type MapLens = "priority" | "evidence" | "action" | "custom";

type OverlayEntry = {
  key: string;
  layer: OverlayLayer;
  color: string;
  layerLabel: string;
  overlay: CityMapOverlay;
};

type ActionEvidenceSelection = {
  key: string;
  cellId: string;
  score: number;
  band: ReturnType<typeof actionReadinessBand>;
  method: string;
  properties: Record<string, unknown>;
};

type MapDebugState = {
  heatLayerReady: boolean;
  coolingLayerReady: boolean;
  scenarioLayerReady: boolean;
  heatVisibility: string;
  coolingVisibility: string;
  scenarioVisibility: string;
  heatRenderedCount: number;
  coolingRenderedCount: number;
  scenarioRenderedCount: number;
  severityFilter: SeverityFilter;
};

const METHOD_GUIDES = {
  cheeger: {
    path: "/methods/cheeger-bottlenecks-method",
    title: "Cheeger bottleneck method",
    summary: "How the graph identifies weakly connected heat-and-cooling seams.",
    pdfMeta: "Recommended · 2 pages · 74 KB",
    wordMeta: "Editable for review and annotation · 12 KB",
    markdownMeta: "Plain text with equations and implementation pointers · 2 KB",
  },
  cooling: {
    path: "/methods/low-cooling-access-method",
    title: "Cooling-gap method",
    summary: "How the network turns modeled access constraints into a plain-language cooling-gap score.",
    pdfMeta: "Recommended · 2 pages · 61 KB",
    wordMeta: "Editable for review and annotation · 12 KB",
    markdownMeta: "Plain text with equations and implementation pointers · 2 KB",
  },
  interventions: {
    path: "/methods/scenario-interventions-method",
    title: "Scenario intervention method",
    summary: "How planning placements are connected to evidence without overstating impact.",
    pdfMeta: "Recommended · 2 pages · 53 KB",
    wordMeta: "Editable for review and annotation · 12 KB",
    markdownMeta: "Plain text with equations and implementation pointers · 2 KB",
  },
} as const;

type MethodGuideKey = keyof typeof METHOD_GUIDES;

function MethodGuideLink({ guideKey, open, onToggle }: { guideKey: MethodGuideKey; open: boolean; onToggle: () => void }) {
  const guide = METHOD_GUIDES[guideKey];
  const hasVerifiedRichFormats = guideKey !== "cooling";
  return (
    <div className={`map-method-card${open ? " is-open" : ""}`}>
      <button type="button" className="map-method-open" onClick={onToggle} aria-expanded={open}>
        <span className="map-method-book" aria-hidden="true">📖</span>
        <span><strong>Download method note</strong><small>{guide.summary}</small></span>
        <span className="map-method-open-icon" aria-hidden="true">{open ? "−" : "↓"}</span>
      </button>
      {open ? (
        <div className="map-method-format-picker" aria-label={`Download formats for ${guide.title}`}>
          <div className="map-method-format-heading"><strong>{guide.title}</strong><span>{hasVerifiedRichFormats ? "Choose the format that suits your purpose." : "Read the current, versioned method note."}</span></div>
          {hasVerifiedRichFormats ? <a href={`${guide.path}.pdf`} download><b>PDF <em>Best for most people</em></b><span>Read, print, or cite <small>{guide.pdfMeta}</small></span><i>Download</i></a> : null}
          {hasVerifiedRichFormats ? <a href={`${guide.path}.docx`} download><b>Word</b><span>{guide.wordMeta}</span><i>Download</i></a> : null}
          <a href={`${guide.path}.md`} download><b>Markdown</b><span>{guide.markdownMeta}</span><i>Download</i></a>
        </div>
      ) : null}
    </div>
  );
}

type FeatureBounds = {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
};

function safeHasLayer(map: MapLibreMap | null, layerId: string) {
  if (!map) {
    return false;
  }
  try {
    return Boolean(map.getLayer(layerId));
  } catch {
    return false;
  }
}

function scoreLabel(value: number) {
  if (value >= 80) return "High";
  if (value >= 50) return "Medium";
  return "Low";
}

function normalizeScoreClass(value: string) {
  return value.trim().toLowerCase();
}

function safeToFixed(value: unknown, digits: number = 1): string {
  if (value === null || value === undefined) return "—";
  const num = Number(value);
  return Number.isNaN(num) ? "—" : num.toFixed(digits);
}

function actionReadinessBand(value: number) {
  if (value >= 80) return { label: "Investigate first", tone: "high" };
  if (value >= 50) return { label: "Investigate next", tone: "medium" };
  return { label: "Lower signal", tone: "low" };
}

function actionReadinessMethod(properties: Record<string, unknown> | undefined) {
  const method = properties?.action_readiness_method ?? properties?.derivationMethod;
  if (typeof method === "string" && method.trim()) return method;
  return "60% normalized heat need + 40% cooling gap";
}

function escapePopupText(value: unknown) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function geoJsonPoints(geometry: GeoJsonFeature["geometry"]): Array<[number, number]> {
  const points: Array<[number, number]> = [];
  const walk = (value: unknown) => {
    if (!Array.isArray(value)) return;
    if (value.length >= 2 && typeof value[0] === "number" && typeof value[1] === "number") {
      points.push([value[0], value[1]]);
      return;
    }
    value.forEach(walk);
  };
  walk(geometry?.coordinates);
  return points;
}

function geoJsonRingContainsPoint(lng: number, lat: number, ring: Array<[number, number]>) {
  let inside = false;
  let previous = ring.length - 1;
  for (let index = 0; index < ring.length; index += 1) {
    const [x, y] = ring[index];
    const [previousX, previousY] = ring[previous];
    if ((y > lat) !== (previousY > lat) && lng < ((previousX - x) * (lat - y)) / (previousY - y || 1e-18) + x) inside = !inside;
    previous = index;
  }
  return inside;
}

function geoJsonBoundaryPolygons(boundary: GeoJsonFeatureCollection | null | undefined): Array<Array<Array<[number, number]>>> {
  const polygons: Array<Array<Array<[number, number]>>> = [];
  for (const feature of boundary?.features ?? []) {
    const geometry = feature.geometry;
    if (!geometry) continue;
    if (geometry.type === "Polygon") {
      polygons.push((geometry.coordinates as unknown[][]).map((ring) => ring.filter((point): point is [number, number] => Array.isArray(point) && typeof point[0] === "number" && typeof point[1] === "number")));
    } else if (geometry.type === "MultiPolygon") {
      for (const polygon of geometry.coordinates as unknown[][][]) {
        polygons.push(polygon.map((ring) => ring.filter((point): point is [number, number] => Array.isArray(point) && typeof point[0] === "number" && typeof point[1] === "number")));
      }
    }
  }
  return polygons.filter((polygon) => polygon[0]?.length >= 3);
}

function clipGeoJsonToBoundary(payload: GeoJsonFeatureCollection, boundary: GeoJsonFeatureCollection | null | undefined): GeoJsonFeatureCollection {
  const polygons = geoJsonBoundaryPolygons(boundary);
  if (!polygons.length) return payload;
  const features = payload.features.filter((feature) => {
    const points = geoJsonPoints(feature.geometry);
    return points.length > 0 && polygons.some((polygon) =>
      points.every(([lng, lat]) => geoJsonRingContainsPoint(lng, lat, polygon[0]) && !polygon.slice(1).some((hole) => geoJsonRingContainsPoint(lng, lat, hole))),
    );
  });
  return {
    ...payload,
    features,
    properties: {
      ...(payload as GeoJsonFeatureCollection & { properties?: Record<string, unknown> }).properties,
      sourceFeatureCount: payload.features.length,
      displayFeatureCount: features.length,
      outsideBoundaryFeatureCount: Math.max(0, payload.features.length - features.length),
      boundaryPolicy: "feature-vertices-inside-municipal-boundary",
    },
  } as GeoJsonFeatureCollection;
}

/**
 * Read the shared cooling-access contract while accepting legacy city exports.
 * A literal zero is valid, so this deliberately checks for finite values rather
 * than using `||`, which would incorrectly replace zero or missing data.
 */
function coolingAccessValue(properties: Record<string, unknown> | null | undefined): number | null {
  if (!properties) return null;
  for (const key of ["cooling_access", "cooling_access_score", "access_score", "score"]) {
    const value = Number(properties[key]);
    if (properties[key] !== null && properties[key] !== undefined && Number.isFinite(value)) {
      return value;
    }
  }
  // Legacy static bundles expose the source access score in camelCase. Its
  // direction is the inverse of the displayed constraint, so normalize it to
  // the same 0–100 low-access scale used by the API response.
  const legacyValue = Number(properties.coolingAccessScore);
  if (properties.coolingAccessScore !== null && properties.coolingAccessScore !== undefined && Number.isFinite(legacyValue)) {
    return 100 - legacyValue;
  }
  return null;
}

function coolingGapCalculation(properties: Record<string, unknown> | null | undefined, score: number | null): string {
  const resistance = Number(properties?.cooling_sink_resistance_proxy);
  const legacyAccess = Number(properties?.coolingAccessScore);
  if (Number.isFinite(resistance)) {
    return `Cooling gap score = the normalized modeled cooling-sink resistance proxy (0–100). This cell’s resistance proxy is ${resistance.toFixed(1)}; higher means a larger modeled gap and a harder route to inferred cooling.`;
  }
  if (Number.isFinite(legacyAccess)) {
    return `Cooling gap score = 100 − the legacy modeled access score (${legacyAccess.toFixed(1)}). This keeps the display direction intuitive: higher means a larger modeled gap.`;
  }
  if (score === null) {
    return "This cell is flagged as a cooling gap, but the loaded evidence does not include enough numeric detail to reconstruct its score.";
  }
  return `The city evidence package supplies a normalized cooling-gap score of ${score.toFixed(1)} on a 0–100 scale. Higher means a larger modeled gap; the underlying route inputs are not included in this cell export.`;
}

function observedTemperatureMarkup(properties: Record<string, unknown> | undefined): string {
  if (!properties) return "";
  // Component-wise overlays use temperatureC/lst; raw thermal cells use temp_c.
  // Keep this lookup generic so future city packages can use either contract.
  const rawTemperature = properties.temperatureC ?? properties.temp_c ?? properties.lst;
  if (rawTemperature === null || rawTemperature === undefined || Number.isNaN(Number(rawTemperature))) {
    return "";
  }
  const celsius = Number(rawTemperature);
  const fahrenheit = (celsius * 9) / 5 + 32;
  return `<div style="font-size:12px; color:#102033; margin-top:5px; font-weight:700;">Satellite land-surface temperature: ${celsius.toFixed(1)}°C (${fahrenheit.toFixed(1)}°F)</div><div style="font-size:10px; color:#405866; margin-top:3px; line-height:1.35;">Not near-surface air temperature or personal exposure.</div>`;
}

function overlayNarrative(entry: OverlayEntry, isRanked: boolean) {
  const primaryClass = entry.layer === "heat"
    ? entry.overlay.properties?.cheeger_priority_class ?? entry.overlay.properties?.priority_class
    : entry.overlay.properties?.cooling_access_class ?? entry.overlay.properties?.access_class;
  const classLabel = typeof primaryClass === "string" && primaryClass.trim() ? primaryClass : entry.overlay.scoreClass;
  if (!isRanked) {
    return `${entry.layerLabel} polygon flagged as ${classLabel.toLowerCase()}. The bundled analysis identifies this as a low-access condition, but does not provide enough variation to rank it against the other flagged zones.`;
  }
  return `${entry.layerLabel} polygon with ${classLabel.toLowerCase()} severity and score ${safeToFixed(entry.overlay.score, 1)}.`;
}

function visibleUnderFilter(overlay: CityMapOverlay, filter: SeverityFilter) {
  if (filter === "all") {
    return true;
  }
  return normalizeScoreClass(overlay.scoreClass) === filter;
}

function featureId(feature: GeoJsonFeature, index: number) {
  return String(feature.id ?? feature.properties?.cell_id ?? feature.properties?.id ?? index);
}

function featureBounds(feature: GeoJsonFeature | null | undefined): FeatureBounds | null {
  const coordinates: number[][] = [];
  const visit = (value: unknown) => {
    if (!Array.isArray(value)) {
      return;
    }
    if (value.length >= 2 && typeof value[0] === "number" && typeof value[1] === "number") {
      coordinates.push([value[0], value[1]]);
      return;
    }
    for (const child of value) {
      visit(child);
    }
  };

  visit(feature?.geometry?.coordinates);
  if (!coordinates.length) {
    return null;
  }

  let minLng = coordinates[0][0];
  let maxLng = coordinates[0][0];
  let minLat = coordinates[0][1];
  let maxLat = coordinates[0][1];
  for (const [lng, lat] of coordinates) {
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }

  return { minLng, minLat, maxLng, maxLat };
}

function overlayFeature(overlay: CityMapOverlay): GeoJsonFeature | null {
  if (!overlay.points.length) {
    return null;
  }
  const ring = overlay.points.map((point) => [point.x, point.y]);
  const [firstLng, firstLat] = ring[0] ?? [];
  const [lastLng, lastLat] = ring[ring.length - 1] ?? [];
  if (firstLng !== lastLng || firstLat !== lastLat) {
    ring.push([firstLng, firstLat]);
  }

  return {
    type: "Feature",
    id: overlay.id,
    geometry: {
      type: "Polygon",
      coordinates: [ring],
    },
    properties: overlay.properties ?? {},
  };
}

function overlaySourceTargetId(entry: OverlayEntry | null): string | undefined {
  if (!entry) return undefined;
  const properties = entry.overlay.properties ?? {};
  const candidate = properties.cellId ?? properties.cell_id ?? properties.targetId ?? properties.gridId;
  return typeof candidate === "string" || typeof candidate === "number" ? String(candidate) : undefined;
}

function overlayCentroid(overlay: CityMapOverlay) {
  if (!overlay.points.length) {
    return null;
  }
  const total = overlay.points.reduce(
    (acc, point) => ({ x: acc.x + point.x, y: acc.y + point.y }),
    { x: 0, y: 0 },
  );
  return {
    lng: total.x / overlay.points.length,
    lat: total.y / overlay.points.length,
  };
}

function truthLabel(status: "observed" | "derived" | "derived_candidate" | "observed_derived_candidate" | "observed_plus_modeled" | "estimated" | "illustrative" | "synthetic_fixture") {
  switch (status) {
    case "observed":
      return "Observed";
    case "derived":
      return "Derived";
    case "derived_candidate":
      return "Derived candidate";
    case "observed_derived_candidate":
      return "Observed-derived candidate";
    case "observed_plus_modeled":
      return "Observed + modeled";
    case "estimated":
      return "Estimated";
    case "illustrative":
      return "Illustrative";
    case "synthetic_fixture":
      return "Synthetic Fixture";
  }
}

function formatLiveTimestamp(value: string | null | undefined) {
  if (!value) {
    return "Not yet available";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(date);
}

function liveThermalStatusLabel(status: CityMapData["liveThermalAdapter"]["status"]) {
  switch (status) {
    case "configured":
      return "Live adapters ready";
    case "refreshing":
      return "Refreshing";
    case "backup":
      return "Cached fallback";
    case "error":
      return "Refresh issue";
    case "planned":
      return "Configured but paused";
    default:
      return "Bundled study only";
  }
}

function liveThermalStatusTone(status: CityMapData["liveThermalAdapter"]["status"]) {
  switch (status) {
    case "configured":
      return "configured";
    case "refreshing":
      return "refreshing";
    case "backup":
      return "backup";
    case "error":
      return "error";
    case "planned":
      return "planned";
    default:
      return "unavailable";
  }
}

function shortScenarioLabel(label: string) {
  const cleaned = label.replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return "Scenario";
  }
  if (cleaned.length <= 12) {
    return cleaned;
  }
  const words = cleaned.split(" ");
  const short = words.slice(0, 2).join(" ");
  if (short.length <= 12) {
    return short;
  }
  return `${cleaned.slice(0, 11).trimEnd()}…`;
}

function shortInterventionLabel(label: string) {
  const cleaned = label.replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return "Intervention";
  }
  if (cleaned.length <= 22) {
    return cleaned;
  }
  const words = cleaned.split(" ");
  const short = words.slice(0, 3).join(" ");
  if (short.length <= 22) {
    return short;
  }
  return `${cleaned.slice(0, 21).trimEnd()}…`;
}

type ScenarioInfluenceResult = {
  available: boolean;
  affectedZoneCount: number;
  averagePriorityShift: number;
  beforeAveragePriority: number;
  afterAveragePriority: number;
};

function distanceSquared(leftLng: number, leftLat: number, rightLng: number, rightLat: number) {
  const dx = leftLng - rightLng;
  const dy = leftLat - rightLat;
  return (dx * dx) + (dy * dy);
}

function geometryCentroid(feature: GeoJsonFeature | null | undefined) {
  const coordinates: number[][] = [];
  const visit = (value: unknown) => {
    if (!Array.isArray(value)) {
      return;
    }
    if (value.length >= 2 && typeof value[0] === "number" && typeof value[1] === "number") {
      coordinates.push([value[0], value[1]]);
      return;
    }
    for (const child of value) {
      visit(child);
    }
  };

  visit(feature?.geometry?.coordinates);
  if (!coordinates.length) {
    return null;
  }

  const total = coordinates.reduce((acc, [lng, lat]) => ({ lng: acc.lng + lng, lat: acc.lat + lat }), { lng: 0, lat: 0 });
  return {
    lng: total.lng / coordinates.length,
    lat: total.lat / coordinates.length,
  };
}

function scenarioKindHeatImpact(kind: string) {
  const normalized = kind.toLowerCase();
  if (normalized.includes("tree") || normalized.includes("green_wall")) return 0.18;
  if (normalized.includes("shade")) return 0.16;
  if (normalized.includes("roof")) return 0.13;
  if (normalized.includes("reflect")) return 0.11;
  if (normalized.includes("cooling")) return 0.1;
  if (normalized.includes("permeable_paving")) return 0.09;
  if (normalized.includes("whole_city")) return 0.2;
  return 0.08;
}

function scenarioBudgetIntensity(budgetUsd: number) {
  const normalizedBudget = Math.max(0, budgetUsd || 0);
  const minBudget = 50000;
  const maxBudget = 1000000;
  const clamped = Math.max(minBudget, Math.min(maxBudget, normalizedBudget));
  const numerator = Math.log1p(clamped / minBudget);
  const denominator = Math.log1p(maxBudget / minBudget);
  return Math.max(0, Math.min(1, numerator / denominator));
}

function scenarioComparisonAmplitude(marker: ScenarioMapMarker) {
  const budgetIntensity = scenarioBudgetIntensity(marker.budgetUsd || 0);
  const budgetScale = 0.8 + (budgetIntensity * 1.95);
  const emphasisScale = marker.emphasis ? 1.08 : 0.92;
  return scenarioKindHeatImpact(marker.icon) * budgetScale * emphasisScale;
}

function scenarioInfluencePreview(
  heatGeojson: GeoJsonFeatureCollection | null | undefined,
  markers: ScenarioMapMarker[],
  bounds: CityMapData["bounds"],
): ScenarioInfluenceResult {
  if (!heatGeojson || !heatGeojson.features.length || !markers.length) {
    return {
      available: false,
      affectedZoneCount: 0,
      averagePriorityShift: 0,
      beforeAveragePriority: 0,
      afterAveragePriority: 0,
    };
  }

  const diagonal = bounds ? Math.max(0.001, Math.sqrt(((bounds.maxLng - bounds.minLng) ** 2) + ((bounds.maxLat - bounds.minLat) ** 2))) : 1;
  const totalBudgetUsd = markers.reduce((sum, marker) => sum + Math.max(0, marker.budgetUsd || 0), 0);
  const budgetIntensity = scenarioBudgetIntensity(totalBudgetUsd || 0);
  const influenceRadius = diagonal * (0.12 + (budgetIntensity * 0.14));
  const heatReductionCap = 14 + (budgetIntensity * 32);
  let beforeTotal = 0;
  let afterTotal = 0;
  let affectedZoneCount = 0;

  for (const feature of heatGeojson.features) {
    const priority = Number(feature.properties?.priority ?? feature.properties?.score ?? 0);
    beforeTotal += priority;
    const centroid = geometryCentroid(feature);
    let reduction = 0;
    if (centroid) {
      for (const marker of markers) {
        const distance = Math.sqrt(distanceSquared(centroid.lng, centroid.lat, marker.lng, marker.lat));
        const proximity = Math.exp(-Math.pow(distance / influenceRadius, 2));
        const markerBudgetBoost = 16 + (scenarioBudgetIntensity(marker.budgetUsd || 0) * 22);
        reduction += scenarioComparisonAmplitude(marker) * proximity * markerBudgetBoost;
      }
    }
    const projectedPriority = Math.max(0, Math.min(100, priority - Math.min(heatReductionCap, reduction)));
    afterTotal += projectedPriority;
    if (priority - projectedPriority >= 1) affectedZoneCount += 1;
  }

  return {
    available: affectedZoneCount > 0,
    affectedZoneCount,
    averagePriorityShift: Number(((beforeTotal - afterTotal) / Math.max(1, heatGeojson.features.length)).toFixed(1)),
    beforeAveragePriority: beforeTotal / heatGeojson.features.length,
    afterAveragePriority: afterTotal / heatGeojson.features.length,
  };
}

function scenarioMechanismLabel(kind: string, fallbackText = "") {
  const text = `${kind} ${fallbackText}`.toLowerCase();
  if (text.includes("green_wall") || text.includes("green wall") || text.includes("vertical greening")) {
    return "Vertical greening and edge shading";
  }
  if (text.includes("permeable_paving") || text.includes("permeable paving") || text.includes("permeable pavement")) {
    return "Evaporative surface cooling and runoff relief";
  }
  if (text.includes("transit_shade") || text.includes("transit shade") || text.includes("transit stop") || text.includes("waiting area")) {
    return "Transit-stop shade for stationary exposure";
  }
  if (text.includes("tree") || text.includes("canopy") || text.includes("plant") || text.includes("green")) {
    return "Shade plus evapotranspiration";
  }
  if (text.includes("shade")) {
    return "Direct solar shade reduction";
  }
  if (text.includes("roof")) {
    return "Lower roof heat gain and re-radiation";
  }
  if (text.includes("reflect")) {
    return "Higher reflectance and lower surface absorption";
  }
  if (text.includes("cooling") || text.includes("node") || text.includes("access") || text.includes("pocket")) {
    return "Cooling access and relief distribution";
  }
  if (text.includes("water")) {
    return "Evaporative and thermal buffering";
  }
  return "Localized heat mitigation";
}

function thermalSourceTheme(sourceId: string) {
  const normalizedSourceId = sourceId.toLowerCase();
  if (normalizedSourceId === "landsat" || normalizedSourceId.startsWith("landsat-")) {
    return {
      chipClass: "thermal-chip-landsat",
      rampLow: "#e0f2fe",
      rampMid: "#fde68a",
      rampHot: "#fb923c",
      rampPeak: "#be123c",
      // Corridor geometry has one shared semantic color across all sources
      // and cities. The surface ramp may vary by source; the corridor must
      // remain recognizable as a corridor rather than a second heat scale.
      corridor: "#f97316",
      summary: "Broad city pattern",
      story: "Landsat gives the steadier city-scale heat pattern.",
    };
  }
  if (normalizedSourceId === "ecostress" || normalizedSourceId.startsWith("ecostress-")) {
    return {
      chipClass: "thermal-chip-ecostress",
      rampLow: "#dbeafe",
      rampMid: "#bfdbfe",
      rampHot: "#c4b5fd",
      rampPeak: "#6d28d9",
      corridor: "#f97316",
      summary: "Sharper hot-spot view",
      story: "ECOSTRESS gives the sharper local hot-spot read.",
    };
  }
  return {
    chipClass: "",
    rampLow: "#e2e8f0",
    rampMid: "#cbd5e1",
    rampHot: "#94a3b8",
    rampPeak: "#475569",
    corridor: "#f97316",
    summary: "Thermal study source",
    story: "This source provides bundled thermal study context.",
  };
}

function isPromotedThermalSource(source: CityMapData["thermalSources"][number]) {
  return source.truthStatus !== "observed_derived_candidate" && source.truthStatus !== "derived_candidate";
}

function spectralAnalysisNarrative(data: CityMapData, heatVisibleCount: number, coolingVisibleCount: number, severityFilter: SeverityFilter) {
  const filterLabel = severityFilter === "all" ? "all severity bands" : `${severityFilter} severity`;
  return `The highlighted story is the model output: ${heatVisibleCount} Cheeger bottleneck features and ${coolingVisibleCount} cooling-gap cells are currently visible under ${filterLabel}. The Cheeger layer identifies low-conductance structure in the chosen graph; the cooling-gap layer independently shows where modeled routes to inferred cooling sinks are more constrained. Thermal sources provide contextual evidence, not a causal explanation.`;
}

function spectralMathNarrative(heatVisibleCount: number, coolingVisibleCount: number) {
  return `This workflow makes its assumptions inspectable. It uses graph-based spectral structure to identify ${heatVisibleCount} visible low-conductance features and a separate least-cost cooling-access proxy to show ${coolingVisibleCount} visible cooling gaps. These are distinct analytical lenses; neither is a measurement of heat movement, lived access, or intervention impact.`;
}

function plainMathExplanation(entry: OverlayEntry, isRanked: boolean) {
  if (entry.layer === "heat") {
    return "In plain English: the math is looking for weakly connected seams in the chosen raster graph. A higher derived priority combines local heat with lower modeled cooling access on the cut boundary; it is a reason to investigate, not a prediction of intervention impact.";
  }
  return isRanked
    ? "In plain English: the math is looking for cells where the modeled route to an inferred cooling sink is more constrained. A higher cooling-gap score means a larger modeled gap—not better access—and it does not measure people’s exposure or available relief."
    : "In plain English: this area is flagged as a cooling gap. The current bundled export does not contain enough variation to say one gap is larger or smaller than another, so the interface does not invent a score difference.";
}

function interventionValueBreakdown(entry: OverlayEntry) {
  const score = Math.max(0, Math.min(100, entry.overlay.score));
  const intensity = entry.layer === "heat" ? score : Math.min(100, score * 2.5);
  const urgency = normalizeScoreClass(entry.overlay.scoreClass) === "high" ? 92 : normalizeScoreClass(entry.overlay.scoreClass) === "medium" ? 64 : 38;
  const leverage = entry.layer === "heat" ? Math.min(100, score * 0.92 + 8) : Math.min(100, score * 2 + 12);

  return [
    { label: "Priority score", value: score, tone: entry.layer },
    { label: entry.layer === "heat" ? "Bottleneck intensity" : "Cooling gap", value: intensity, tone: entry.layer },
    { label: "Intervention leverage", value: leverage, tone: "accent" as const },
    { label: "Urgency band", value: urgency, tone: "neutral" as const },
  ];
}

function mitigationSuggestions(entry: OverlayEntry) {
  if (entry.layer === "heat") {
    return [
      "Shade the choke point",
      "Cool roofs nearby",
      "Tree canopy reinforcement",
      "Reflective surface retrofit",
    ];
  }
  return [
    "Add shade access",
    "Expand cooling centers",
    "Plant canopy near homes",
    "Create pocket cooling nodes",
  ];
}

function scenarioActionTheme(action: ScenarioAction) {
  const text = `${action.category} ${action.name} ${action.allocationBasis} ${action.rationale}`.toLowerCase();
  if (text.includes("green wall") || text.includes("vertical greening")) {
    return { kind: "green_wall", color: "#15803d" };
  }
  if (text.includes("permeable paving") || text.includes("permeable pavement")) {
    return { kind: "permeable_paving", color: "#475569" };
  }
  if (text.includes("transit") || text.includes("bus stop") || text.includes("waiting area")) {
    return { kind: "transit_shade", color: "#ea580c" };
  }
  if (text.includes("tree") || text.includes("canopy") || text.includes("plant") || text.includes("green")) {
    return { kind: "tree_canopy", color: "#16a34a" };
  }
  if (text.includes("shade")) {
    return { kind: "shade_corridor", color: "#f59e0b" };
  }
  if (text.includes("cool pavement") || text.includes("cool paving")) {
    return { kind: "cool_pavement", color: "#0f766e" };
  }
  if (text.includes("roof")) {
    return { kind: "cool_roof", color: "#38bdf8" };
  }
  if (text.includes("reflect") || text.includes("cool surface") || text.includes("light surface") || text.includes("surface")) {
    return { kind: "cool_surface", color: "#2563eb" };
  }
  if (text.includes("cooling") || text.includes("center") || text.includes("node") || text.includes("access")) {
    return { kind: "cooling_access", color: "#0ea5a4" };
  }
  if (action.costStatus === "verified_unit_cost") {
    return { kind: "verified_unit_cost", color: "#2563eb" };
  }
  if (action.costStatus === "benchmark_only") {
    return { kind: "benchmark_package", color: "#0f766e" };
  }
  return { kind: "ranking_only", color: "#7c3aed" };
}

function scenarioActionStatusLabel(costStatus: ScenarioAction["costStatus"]) {
  if (costStatus === "verified_unit_cost") {
    return "Verified";
  }
  if (costStatus === "benchmark_only") {
    return "Benchmark";
  }
  return "Ranking";
}

function scenarioActionCostLabel(action: ScenarioAction) {
  const unit = action.measurementUnit?.trim();
  const unitLabel = unit ? `/${unit}` : "";
  if (action.unitCostUsd != null && action.estimatedProgramCostUsd != null) {
    return `Seed ${action.unitCostUsd.toLocaleString()}${unitLabel} · Program ${action.estimatedProgramCostUsd.toLocaleString()}`;
  }
  if (action.estimatedProgramCostUsd != null) {
    return `Program ${action.estimatedProgramCostUsd.toLocaleString()}`;
  }
  if (action.unitCostUsd != null) {
    return `Seed ${action.unitCostUsd.toLocaleString()}${unitLabel}`;
  }
  if (action.allocatedBudgetUsd != null) {
    return `Budget ${action.allocatedBudgetUsd.toLocaleString()}`;
  }
  return "No budget";
}

function scenarioActionIconKind(kind: string, fallbackText = "") {
  const text = `${kind} ${fallbackText}`.toLowerCase();
  if (text.includes("green_wall") || text.includes("green wall") || text.includes("vertical greening")) {
    return "green_wall";
  }
  if (text.includes("permeable_paving") || text.includes("permeable paving") || text.includes("permeable pavement")) {
    return "permeable_paving";
  }
  if (text.includes("cool pavement") || text.includes("cool paving")) {
    return "cool_pavement";
  }
  if (text.includes("transit_shade") || text.includes("transit shade") || text.includes("transit stop") || text.includes("waiting area")) {
    return "transit_shade";
  }
  if (text.includes("tree") || text.includes("canopy") || text.includes("plant") || text.includes("green")) {
    return "tree";
  }
  if (text.includes("shade")) {
    return "shade";
  }
  if (text.includes("roof")) {
    return "roof";
  }
  if (text.includes("cool surface") || text.includes("light surface") || text.includes("reflect")) {
    return "cool_surface";
  }
  if (text.includes("cooling") || text.includes("node") || text.includes("access") || text.includes("pocket")) {
    return "cooling_access";
  }
  if (text.includes("water")) {
    return "water";
  }
  if (text.includes("whole_city")) {
    return "whole_city";
  }
  if (text.includes("verified")) {
    return "verified";
  }
  if (text.includes("benchmark")) {
    return "benchmark";
  }
  return "pin";
}

function scenarioActionIconMarkup(kind: string, fallbackText = "") {
  const iconKind = scenarioActionIconKind(kind, fallbackText);
  if (iconKind === "tree") {
    return `
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 14V20" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
        <path d="M9.2 20H14.8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
        <path d="M6.7 11.2C6.7 7.8 9.2 5.4 12 5.4C14.8 5.4 17.3 7.8 17.3 11.2C17.3 13.9 15.2 15.9 12 15.9C8.8 15.9 6.7 13.9 6.7 11.2Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
        <path d="M8.3 10.2C9.1 8.7 10.5 7.8 12 7.8C13.5 7.8 14.9 8.7 15.7 10.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity="0.84"/>
      </svg>`;
  }
  if (iconKind === "green_wall") {
    return `
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M7.4 5.6H16.6V18.4H7.4V5.6Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M10 5.6V18.4M14 5.6V18.4" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" opacity="0.76"/>
        <path d="M8.2 9.1C8.8 7.7 10 6.9 11.4 6.9C11.4 8.3 10.7 9.5 9.6 10.1C8.8 10 8.2 9.7 8.2 9.1Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
        <path d="M15.8 12.7C15.2 11.3 14 10.5 12.6 10.5C12.6 11.9 13.3 13.1 14.4 13.7C15.2 13.6 15.8 13.3 15.8 12.7Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
        <path d="M8.6 14.9C9.3 13.8 10.3 13.1 11.6 13.1C11.5 14.2 11 15.1 10.1 15.8C9.3 15.7 8.8 15.4 8.6 14.9Z" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round" opacity="0.9"/>
      </svg>`;
  }
  if (iconKind === "shade") {
    return `
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M5 11.5C7 7.8 16.9 7.8 19 11.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M5.8 11.7H18.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity="0.85"/>
        <path d="M12 11.7V19.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M9.9 19.5H14.1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M12 5.2V8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity="0.7"/>
      </svg>`;
  }
  if (iconKind === "permeable_paving") {
    return `
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M5.2 8H18.8V16H5.2V8Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
        <path d="M8.2 8V16M12 8V16M15.8 8V16M5.2 12H18.8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" opacity="0.82"/>
        <path d="M7.1 10.2H7.4M10.9 10.2H11.2M14.7 10.2H15M7.1 13.8H7.4M10.9 13.8H11.2M14.7 13.8H15" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
        <path d="M17 17.2C17 16.2 18.3 15.4 18.8 14.4C19.3 15.4 20.6 16.2 20.6 17.2C20.6 18.2 19.8 19 18.8 19C17.8 19 17 18.2 17 17.2Z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
      </svg>`;
  }
  if (iconKind === "cool_pavement") {
    return `
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4.5 9.2L12 6L19.5 9.2V17.1L12 20L4.5 17.1V9.2Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
        <path d="M4.8 9.3L12 12.3L19.2 9.3M12 12.3V19.6" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/>
        <path d="M8 14.6H9.6M14.4 14.6H16M8 16.8H9.6M14.4 16.8H16" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" opacity="0.82"/>
      </svg>`;
  }
  if (iconKind === "roof") {
    return `
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4.7 11.7L12 5.8L19.3 11.7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M6.6 10.8V18.3H17.4V10.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M10 18.3V14.4H14V18.3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" opacity="0.86"/>
      </svg>`;
  }
  if (iconKind === "transit_shade") {
    return `
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M5 10.8C6.7 7.8 17.3 7.8 19 10.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M6.2 10.9H17.8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity="0.84"/>
        <path d="M7.6 10.9V18.2M16.4 10.9V18.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
        <path d="M8.6 17.6H15.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
        <path d="M9 14.2H15" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity="0.72"/>
        <path d="M11.2 6.3V8.4M12.8 6.3V8.4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity="0.7"/>
      </svg>`;
  }
  if (iconKind === "cool_surface") {
    return `
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M5 14.6L16.8 10.6L19.2 15.4L7.4 19.4L5 14.6Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
        <path d="M8.2 13.5L10 10.2M12.3 12.1L14.1 8.8M16.4 10.8L18.2 7.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        <path d="M7.4 19.4L5.4 17.5M19.2 15.4L17.2 13.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" opacity="0.7"/>
      </svg>`;
  }
  if (iconKind === "cooling_access") {
    return `
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M5 10.1L12 5L19 10.1V18.7H5V10.1Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
        <path d="M9.4 18.7V13.1H14.6V18.7M12 8.2V11.8M10.2 10H13.8" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M3.3 12H5M19 12H20.7" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"/>
      </svg>`;
  }
  if (iconKind === "water") {
    return `
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 4.2C12 4.2 6.8 9.3 6.8 13.2C6.8 16.1 9.1 18.4 12 18.4C14.9 18.4 17.2 16.1 17.2 13.2C17.2 9.3 12 4.2 12 4.2Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M10.6 14.2C10.9 15.1 11.7 15.7 12.7 15.7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity="0.72"/>
      </svg>`;
  }
  if (iconKind === "whole_city") {
    return `
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M5 6.5H19V17.5H5V6.5Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M9 6.5V17.5M15 6.5V17.5M5 12H19" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity="0.8"/>
        <path d="M7.7 9.1H9.2M14.8 9.1H16.3M7.7 14.9H9.2M14.8 14.9H16.3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity="0.72"/>
      </svg>`;
  }
  if (iconKind === "verified") {
    return `
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 4.5L18.8 7.3V12.1C18.8 15.9 16.3 18.7 12 20.2C7.7 18.7 5.2 15.9 5.2 12.1V7.3L12 4.5Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M8.9 12.1L11.1 14.3L15.3 10.1" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
  }
  if (iconKind === "benchmark") {
    return `
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M6.8 7.2H17.2V16.8H6.8V7.2Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M8.8 7.2V5.4M12 7.2V4.6M15.2 7.2V5.4M8.8 16.8V18.6M12 16.8V19.4M15.2 16.8V18.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity="0.8"/>
        <path d="M9.2 12H14.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
      </svg>`;
  }
  return `
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 4.8L19 12L12 19.2L5 12L12 4.8Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M12 8.2V15.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity="0.8"/>
    </svg>`;
}

function appendScenarioIcon(target: HTMLElement, kind: string, fallbackText = "") {
  const documentFragment = new DOMParser().parseFromString(
    scenarioActionIconMarkup(kind, fallbackText),
    "image/svg+xml",
  );
  const svg = documentFragment.documentElement;
  if (svg?.tagName.toLowerCase() !== "svg" || documentFragment.querySelector("parsererror")) return;
  const importedSvg = document.importNode(svg, true) as unknown as SVGElement;
  // Keep the imported node portable across browser and map-overlay DOM
  // implementations. Attribute styling is safer than assuming an imported
  // SVG exposes a mutable CSSStyleDeclaration.
  importedSvg.setAttribute("color", "currentColor");
  target.replaceChildren(importedSvg);
}

type ScenarioActionIconProps = {
  kind: string;
  fallbackText?: string;
};

function ScenarioActionIcon({ kind, fallbackText = "" }: ScenarioActionIconProps) {
  const iconKind = scenarioActionIconKind(kind, fallbackText);
  const iconRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (iconRef.current) appendScenarioIcon(iconRef.current, iconKind, fallbackText);
  }, [fallbackText, iconKind]);
  return (
    <span
      ref={iconRef}
      className={`scenario-action-icon is-${iconKind}`}
      aria-hidden="true"
    />
  );
}

function scenarioLocationPool(action: ScenarioAction, heatEntries: OverlayEntry[], coolingEntries: OverlayEntry[]) {
  const actionText = `${action.category} ${action.name} ${action.allocationBasis} ${action.rationale}`.toLowerCase();
  const preferCooling = actionText.includes("cooling") || actionText.includes("center") || actionText.includes("access") || actionText.includes("node") || actionText.includes("pocket");
  const preferHeat = actionText.includes("shade") || actionText.includes("tree") || actionText.includes("canopy") || actionText.includes("roof") || actionText.includes("reflect");
  const heatSorted = [...heatEntries].sort((left, right) => right.overlay.score - left.overlay.score);
  const coolingSorted = [...coolingEntries].sort((left, right) => right.overlay.score - left.overlay.score);
  if (preferCooling) {
    return [...coolingSorted, ...heatSorted];
  }
  if (preferHeat) {
    return [...heatSorted, ...coolingSorted];
  }
  return [...heatSorted, ...coolingSorted];
}

function fallbackScenarioCentroid(bounds: CityMapData["bounds"]) {
  if (!bounds) {
    return null;
  }
  return {
    lng: (bounds.minLng + bounds.maxLng) / 2,
    lat: (bounds.minLat + bounds.maxLat) / 2,
  };
}

type ScenarioInterventionOption = {
  kind: string;
  label: string;
  detail: string;
  color: string;
};

type ScenarioInterventionFeature = {
  lng: number;
  lat: number;
  kind: string;
  label: string;
  detail: string;
  color: string;
  budgetUsd: number;
  order: number;
  evidenceArea?: string;
  placementScore?: ScenarioPlacementScore;
};

type ScenarioMapMarker = ScenarioInterventionFeature & {
  scenarioId: string;
  scenarioLabel: string;
  icon: string;
  emphasis: boolean;
};

type ScenarioPlacementAnchor = {
  lng: number;
  lat: number;
  layer: OverlayLayer;
  score: number;
  label: string;
};

type ScenarioPlacementScore = {
  evidence: number;
  priority: number;
  layerFit: number;
  separation: number;
  total: number;
  explanation: string;
};

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

function cityDiagonal(bounds: CityMapData["bounds"]) {
  if (!bounds) {
    return 1;
  }
  const lngSpan = Math.max(0.001, bounds.maxLng - bounds.minLng);
  const latSpan = Math.max(0.001, bounds.maxLat - bounds.minLat);
  return Math.max(0.001, Math.sqrt((lngSpan * lngSpan) + (latSpan * latSpan)));
}

function normalizedAnchorDistance(left: ScenarioPlacementAnchor, right: ScenarioPlacementAnchor, bounds: CityMapData["bounds"]) {
  return Math.sqrt((left.lng - right.lng) ** 2 + (left.lat - right.lat) ** 2) / cityDiagonal(bounds);
}

function formatScenarioPlacementExplanation(score: ScenarioPlacementScore, anchor: ScenarioPlacementAnchor) {
  return `evidence-placement score ${safeToFixed(score.total, 2)} = ${safeToFixed(score.evidence, 2)} evidence + ${safeToFixed(score.priority, 2)} action rank + ${safeToFixed(score.layerFit, 2)} evidence fit + ${safeToFixed(score.separation, 2)} distribution, anchored to ${anchor.label}`;
}

function scenarioPlacementScore(
  action: ScenarioAction,
  candidate: ScenarioPlacementAnchor,
  index: number,
  cityBounds: CityMapData["bounds"],
  placedAnchors: ScenarioPlacementAnchor[],
  totalActions: number,
): ScenarioPlacementScore {
  const preferredLayers = scenarioPreferredLayers(action);
  const evidence = clamp01(candidate.score / 100);
  const priorityRank = action.priorityRank ?? totalActions;
  const priority = totalActions <= 1
    ? 1
    : clamp01(1 - ((Math.max(1, priorityRank) - 1) / Math.max(1, totalActions - 1)));
  const layerFit = candidate.layer === preferredLayers[0]
    ? 1
    : preferredLayers.includes(candidate.layer)
      ? 0.82
      : 0.55;
  const separation = placedAnchors.length
    ? clamp01(Math.min(...placedAnchors.map((anchor) => normalizedAnchorDistance(candidate, anchor, cityBounds))))
    : 1;
  const total = (
    (evidence * 0.40)
    + (priority * 0.25)
    + (layerFit * 0.20)
    + (separation * 0.15)
  );
  return {
    evidence,
    priority,
    layerFit,
    separation,
    total,
    explanation: formatScenarioPlacementExplanation({ evidence, priority, layerFit, separation, total, explanation: "" }, candidate),
  };
}

function chooseScenarioPlacementAnchor(
  action: ScenarioAction,
  index: number,
  anchors: ScenarioPlacementAnchor[],
  cityBounds: CityMapData["bounds"],
  placedAnchors: ScenarioPlacementAnchor[],
  totalActions: number,
): { anchor: ScenarioPlacementAnchor; score: ScenarioPlacementScore } | null {
  if (!anchors.length) {
    return null;
  }

  const uniqueCandidates: ScenarioPlacementAnchor[] = [];
  const seen = new Set<string>();
  for (const candidate of anchors) {
    const key = anchorKey(candidate);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    uniqueCandidates.push(candidate);
  }

  let best: { anchor: ScenarioPlacementAnchor; score: ScenarioPlacementScore } | null = null;
  for (const candidate of uniqueCandidates) {
    if (placedAnchors.some((anchor) => anchorKey(anchor) === anchorKey(candidate))) {
      continue;
    }
    const score = scenarioPlacementScore(action, candidate, index, cityBounds, placedAnchors, Math.max(1, totalActions));
    if (!best || score.total > best.score.total || (score.total === best.score.total && score.separation > best.score.separation)) {
      best = { anchor: candidate, score };
    }
  }

  if (best) {
    return best;
  }

  return null;
}

function scenarioPreferredLayers(action: ScenarioAction): OverlayLayer[] {
  const text = `${action.category} ${action.name} ${action.allocationBasis} ${action.rationale}`.toLowerCase();
  const prefersHeat = text.includes("shade") || text.includes("tree") || text.includes("canopy") || text.includes("roof") || text.includes("reflect");
  const prefersCooling = text.includes("cooling") || text.includes("center") || text.includes("access") || text.includes("node") || text.includes("pocket");
  if (prefersHeat && !prefersCooling) {
    return ["heat", "cooling"];
  }
  if (prefersCooling && !prefersHeat) {
    return ["cooling", "heat"];
  }
  return ["heat", "cooling"];
}

function anchorKey(anchor: ScenarioPlacementAnchor) {
  return `${anchor.layer}:${safeToFixed(anchor.lng, 4)}:${safeToFixed(anchor.lat, 4)}`;
}

function scenarioPlacementAnchors(heatEntries: OverlayEntry[], coolingEntries: OverlayEntry[]) {
  const ranked: ScenarioPlacementAnchor[] = [
    ...heatEntries
      .slice()
      .sort((left, right) => right.overlay.score - left.overlay.score)
      .flatMap((entry) => {
        const centroid = overlayCentroid(entry.overlay);
        if (!centroid) {
          return [];
        }
        return [{
          lng: centroid.lng,
          lat: centroid.lat,
          layer: "heat" as const,
          score: entry.overlay.score,
          label: entry.overlay.label,
        }];
      }),
    ...coolingEntries
      .slice()
      .sort((left, right) => right.overlay.score - left.overlay.score)
      .flatMap((entry) => {
        const centroid = overlayCentroid(entry.overlay);
        if (!centroid) {
          return [];
        }
        return [{
          lng: centroid.lng,
          lat: centroid.lat,
          layer: "cooling" as const,
          score: entry.overlay.score,
          label: entry.overlay.label,
        }];
      }),
  ];

  const deduped: ScenarioPlacementAnchor[] = [];
  const seen = new Set<string>();
  for (const anchor of ranked) {
    const key = anchorKey(anchor);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    deduped.push(anchor);
  }

  return deduped;
}

function scenarioInterventionsForEntry(entry: OverlayEntry | null, budgetUsd: number, planningMode: PlanningMode): ScenarioInterventionFeature[] {
  if (!entry) {
    return [];
  }

  const scenarioPalette: Record<OverlayLayer, ScenarioInterventionOption[]> = {
    heat: [
      { kind: "shade_corridor", label: "Shade the choke point", detail: "Cuts exposed heat at the narrowest circulation seam.", color: "#f59e0b" },
      { kind: "cool_roof", label: "Cool roofs nearby", detail: "Reduces re-radiated heat from surrounding buildings.", color: "#38bdf8" },
      { kind: "tree_canopy", label: "Tree canopy reinforcement", detail: "Adds shade and longer-term surface cooling.", color: "#16a34a" },
      { kind: "reflective_surface", label: "Reflective surface retrofit", detail: "Lowers absorption on the hardest surfaces.", color: "#6366f1" },
    ],
    cooling: [
      { kind: "shade_access", label: "Add shade access", detail: "Creates relief where cooling access is weakest.", color: "#0ea5a4" },
      { kind: "cooling_nodes", label: "Expand cooling nodes", detail: "Adds small public relief points near exposed areas.", color: "#2563eb" },
      { kind: "canopy_link", label: "Plant canopy near homes", detail: "Improves nearby shade and access over time.", color: "#16a34a" },
      { kind: "pocket_cooling", label: "Create pocket cooling nodes", detail: "Combines small cool surfaces with access gains.", color: "#7c3aed" },
    ],
  };

  const modeLimit = planningMode === "whole_city_benchmark"
    ? 1
    : planningMode === "benchmark_share"
      ? 2
      : planningMode === "evidence_first"
        ? 3
        : 4;
  const modeOrder = planningMode === "evidence_first"
    ? [...scenarioPalette[entry.layer]].sort((left, right) => Number(right.kind.includes("shade") || right.kind.includes("roof")) - Number(left.kind.includes("shade") || left.kind.includes("roof")))
    : planningMode === "benchmark_share"
      ? [...scenarioPalette[entry.layer]].sort((left, right) => left.label.localeCompare(right.label))
      : scenarioPalette[entry.layer];
  const budgetTier = budgetUsd >= 500000 ? 4 : budgetUsd >= 250000 ? 3 : 2;
  if (planningMode === "whole_city_benchmark") {
    const centroid = overlayCentroid(entry.overlay);
    if (!centroid) {
      return [];
    }
    return [
      {
        lng: centroid.lng,
        lat: centroid.lat,
        kind: "whole_city_package",
        label: "Whole-city benchmark package",
        detail: "Coarse citywide benchmark anchor for the selected planning focus.",
        color: "#0f766e",
        budgetUsd,
        order: 1,
        evidenceArea: entry.overlay.label,
      },
    ];
  }
  const chosen = modeOrder.slice(0, Math.min(modeLimit, budgetTier));
  const centroid = overlayCentroid(entry.overlay);
  if (!centroid) {
    return [];
  }

  const offsets = [
    [0, 0],
    [0.0011, 0],
    [0, 0.0011],
    [-0.0011, 0.0008],
  ];

  return chosen.map((option, index) => {
    const [dx, dy] = offsets[index] ?? [0, 0];
    const spread = entry.layer === "heat" ? 1.0 : 0.82;
    return {
      lng: centroid.lng + (dx * spread),
      lat: centroid.lat + (dy * spread),
      kind: option.kind,
      label: option.label,
      detail: option.detail,
      color: option.color,
      budgetUsd: Math.round(budgetUsd / Math.max(1, chosen.length)),
      order: index + 1,
      evidenceArea: entry.overlay.label,
    };
  });
}

function scenarioInterventionsForScenarioRecord(
  scenario: ScenarioRecord,
  heatEntries: OverlayEntry[],
  coolingEntries: OverlayEntry[],
  cityBounds: CityMapData["bounds"],
): ScenarioInterventionFeature[] {
  const actions = [...scenario.recommendedActions].filter(isFundedScenarioAction).sort((left, right) => {
    const leftPriority = left.priorityRank ?? Number.MAX_SAFE_INTEGER;
    const rightPriority = right.priorityRank ?? Number.MAX_SAFE_INTEGER;
    return leftPriority - rightPriority;
  });
  if (!actions.length) {
    return [];
  }

  const anchors = scenarioPlacementAnchors(heatEntries, coolingEntries);
  const placedAnchors: ScenarioPlacementAnchor[] = [];

  return actions.map<ScenarioInterventionFeature | null>((action, index) => {
    const theme = scenarioActionTheme(action);
    const placement = chooseScenarioPlacementAnchor(action, index, anchors, cityBounds, placedAnchors, actions.length);
    if (!placement) {
      return null;
    }
    const { anchor, score } = placement;
    placedAnchors.push(anchor);
    return {
      lng: anchor.lng,
      lat: anchor.lat,
      kind: theme.kind,
      label: action.name,
      detail: `${scenario.label} · ${action.category}. ${action.rationale} ${score.explanation}.`,
      color: theme.color,
      budgetUsd: Math.max(0, action.allocatedBudgetUsd ?? Math.round(scenario.budgetUsd / Math.max(1, actions.length))),
      order: index + 1,
      evidenceArea: anchor.label,
      placementScore: score,
    };
  }).filter((item): item is ScenarioInterventionFeature => Boolean(item));
}

function sortedScenarioActions(scenario: ScenarioRecord) {
  return [...scenario.recommendedActions].sort((left, right) => {
    const leftPriority = left.priorityRank ?? Number.MAX_SAFE_INTEGER;
    const rightPriority = right.priorityRank ?? Number.MAX_SAFE_INTEGER;
    return leftPriority - rightPriority;
  });
}

function scenarioMarkersForScenarioRecord(
  scenario: ScenarioRecord,
  scenarioIndex: number,
  heatEntries: OverlayEntry[],
  coolingEntries: OverlayEntry[],
  cityBounds: CityMapData["bounds"],
  selected = false,
): ScenarioMapMarker[] {
  const actions = sortedScenarioActions(scenario).filter(isFundedScenarioAction);
  if (!actions.length) {
    return [];
  }
  const actionsToShow = selected ? actions : actions.slice(0, Math.min(3, actions.length));
  const markers: ScenarioMapMarker[] = [];
  const anchors = scenarioPlacementAnchors(heatEntries, coolingEntries);
  const placedAnchors: ScenarioPlacementAnchor[] = [];

  for (const [actionIndex, action] of actionsToShow.entries()) {
    const placement = chooseScenarioPlacementAnchor(action, actionIndex + scenarioIndex, anchors, cityBounds, placedAnchors, actionsToShow.length);
    if (!placement) {
      continue;
    }
    const { anchor, score } = placement;
    placedAnchors.push(anchor);
    const theme = scenarioActionTheme(action);
    markers.push({
      lng: anchor.lng,
      lat: anchor.lat,
      kind: theme.kind,
      label: action.name,
      detail: `${scenario.label} · ${action.category}. ${action.rationale} ${score.explanation}.`,
      color: theme.color,
      budgetUsd: Math.max(0, action.allocatedBudgetUsd ?? Math.round(scenario.budgetUsd / Math.max(1, actionsToShow.length))),
      order: actionIndex + 1,
      scenarioId: scenario.id,
      scenarioLabel: scenario.label,
      icon: theme.kind,
      emphasis: selected,
      evidenceArea: anchor.label,
      placementScore: score,
    });
  }

  return markers;
}

function previewMarkersForEntry(
  entry: OverlayEntry | null,
  budgetUsd: number,
  planningMode: PlanningMode,
): ScenarioMapMarker[] {
  const items = scenarioInterventionsForEntry(entry, budgetUsd, planningMode);
  if (!items.length) {
    return [];
  }

  return items.map((item) => ({
      ...item,
      scenarioId: "preview",
      scenarioLabel: "Preview",
      icon: scenarioActionIconKind(item.kind, item.label),
      emphasis: true,
    }));
}

function suggestedScenarioBudget(entry: OverlayEntry) {
  if (entry.overlay.score >= 80) return 500000;
  if (entry.overlay.score >= 50) return 250000;
  return 100000;
}

export function CityHeatMap({ data, scenarios, onMapRefresh }: CityHeatMapProps) {
  const initialExperience = deriveCityMapDefaultExperience(data);
  const mapDebugEnabled = typeof window !== "undefined" && (
    window.localStorage.getItem("uhd.map.debug") === "1"
    || new URLSearchParams(window.location.search).get("mapDebug") === "1"
  );
  const renderCountRef = useRef(0);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const maplibreRef = useRef<any>(null);
  const popupRef = useRef<MapLibrePopup | null>(null);
  const scenarioHoverPopupRef = useRef<MapLibrePopup | null>(null);
  const scenarioMarkerRefs = useRef<Array<{ remove: () => void }>>([]);
  const scenarioMarkerElementsRef = useRef<HTMLElement[]>([]);
  const previousSelectedKeyRef = useRef<string | null>(null);
  const previousLiveSceneCapturedAtRef = useRef<string | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [showThermalSurface, setShowThermalSurface] = useState(initialExperience.showThermalSurface);
  // A review-only city may have an observed-derived candidate surface without
  // having a promoted thermal source. Make that evidence discoverable by
  // default, while the surrounding copy continues to distinguish it from a
  // citywide thermal product.
  const hasNoThermalSources = data.thermalSources.length === 0;
  const [showObservedHeat, setShowObservedHeat] = useState(
    Boolean(data.observedHeatGeojson?.features.length && (hasNoThermalSources || !data.thermalSources.some(isPromotedThermalSource))),
  );
  const [showThermalCorridors, setShowThermalCorridors] = useState(false);
  const [showSpatialPatterns, setShowSpatialPatterns] = useState(false);
  const [showHeat, setShowHeat] = useState(initialExperience.showHeat);
  const [showCooling, setShowCooling] = useState(initialExperience.showCooling);
  const [showFiedlerPartition, setShowFiedlerPartition] = useState(false);
  const [renderHeatGeojson, setRenderHeatGeojson] = useState<GeoJsonFeatureCollection | null>(data.heatGeojson);
  const [renderObservedHeatGeojson, setRenderObservedHeatGeojson] = useState<GeoJsonFeatureCollection | null>(data.observedHeatGeojson ?? null);
  const [renderAccessGeojson, setRenderAccessGeojson] = useState<GeoJsonFeatureCollection | null>(data.accessGeojson);
  const [renderFiedlerPartitionGeojson, setRenderFiedlerPartitionGeojson] = useState<GeoJsonFeatureCollection | null>(data.fiedlerPartitionGeojson ?? null);
  const [showHeatSinkHeatmap, setShowHeatSinkHeatmap] = useState(false);
  const [showStudyArea, setShowStudyArea] = useState(true);
  const [showBoundary, setShowBoundary] = useState(true);
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>("all");
  const [activeControlTab, setActiveControlTab] = useState<ControlDeckTab>(initialExperience.controlTab);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selectedActionEvidence, setSelectedActionEvidence] = useState<ActionEvidenceSelection | null>(null);
  const [selectedThermalSourceId, setSelectedThermalSourceId] = useState<string>(data.thermalSources[0]?.id ?? "none");
  const [thermalOpacity, setThermalOpacity] = useState(initialExperience.thermalOpacity);
  const [heatOpacity, setHeatOpacity] = useState(0.58);
  const [coolingOpacity, setCoolingOpacity] = useState(0.42);
  const [heatSinkOpacity, setHeatSinkOpacity] = useState(0.75);
  const [scenarioBudget, setScenarioBudget] = useState<number>(250000);
  const [scenarioPlanningMode, setScenarioPlanningMode] = useState<PlanningMode>("best_under_budget");
  const [selectedScenarioId, setSelectedScenarioId] = useState<string | null>(null);
  const [spatialScenario, setSpatialScenario] = useState<ScenarioRecord | null>(null);
  const [spatialScenarioStatus, setSpatialScenarioStatus] = useState<"idle" | "loading" | "ready" | "unavailable">("idle");
  const [showScenarioInterventions, setShowScenarioInterventions] = useState(false);
  const [showActionReadiness, setShowActionReadiness] = useState(initialExperience.showActionReadiness);
  const [liveThermalBusy, setLiveThermalBusy] = useState<"enable" | "disable" | "refresh" | null>(null);
  const [sidebarTrayOpen, setSidebarTrayOpen] = useState(false);
  const [fullPageLayerTrayOpen, setFullPageLayerTrayOpen] = useState(false);
  const [liveScenePulse, setLiveScenePulse] = useState(false);
  const [fullPageMap, setFullPageMap] = useState(false);
  const [renderActionReadinessGeojson, setRenderActionReadinessGeojson] = useState<GeoJsonFeatureCollection | null>(data.actionReadinessGeojson ?? null);
  const [mapLens, setMapLens] = useState<MapLens>(initialExperience.lens);
  const [openMethodGuide, setOpenMethodGuide] = useState<MethodGuideKey | null>(null);
  const fullPageMapRef = useRef(false);

  // These are the only visibility values allowed to reach MapLibre. A lens
  // owns its semantic layer set; raw checkbox state is honored only in Custom.
  // This prevents stale state from rendering an orange action layer under a
  // Priority label.
  const effectiveShowHeat = mapLens === "priority" || (mapLens === "custom" && showHeat);
  const effectiveShowCooling = mapLens === "priority" || (mapLens === "custom" && showCooling);
  const effectiveShowActionReadiness = mapLens === "action" || (mapLens === "custom" && showActionReadiness);
  const effectiveShowThermalSurface = mapLens === "evidence" || (mapLens === "custom" && showThermalSurface);
  const effectiveShowThermalCorridors = mapLens === "custom" && showThermalCorridors;

  // Layer visibility is city-scoped. Without this reset, switching cities can
  // preserve an action-readiness or thermal toggle from the previous city
  // while the lens label describes another layer. Select the first useful
  // experience from the evidence that this city has actually released.
  useEffect(() => {
    const nextExperience = deriveCityMapDefaultExperience(data);
    setMapLens(nextExperience.lens);
    setActiveControlTab(nextExperience.controlTab);
    setShowHeat(nextExperience.showHeat);
    setShowCooling(nextExperience.showCooling);
    setShowActionReadiness(nextExperience.showActionReadiness);
    setShowThermalSurface(nextExperience.showThermalSurface);
    setThermalOpacity(nextExperience.thermalOpacity);
    setShowThermalCorridors(false);
    setShowSpatialPatterns(false);
    setShowFiedlerPartition(false);
    setShowHeatSinkHeatmap(false);
    setShowScenarioInterventions(false);
    setSelectedKey(null);
    setSelectedActionEvidence(null);
    setSelectedScenarioId(null);
    setSpatialScenario(null);
    setSpatialScenarioStatus("idle");
    setSelectedThermalSourceId(data.thermalSources[0]?.id ?? "none");
  }, [data.cityId]);

  // Keep the displayed lens and layer state as one invariant. Event handlers
  // can be interrupted by a city/query transition; this generic guard makes
  // it impossible for a Priority label to render Action or Evidence layers.
  useEffect(() => {
    if (mapLens === "priority") {
      setShowHeat(true);
      setShowCooling(true);
      setShowActionReadiness(false);
      setShowThermalSurface(false);
      setShowThermalCorridors(false);
      setShowScenarioInterventions(false);
    } else if (mapLens === "evidence") {
      setShowHeat(false);
      setShowCooling(false);
      setShowActionReadiness(false);
      setShowThermalSurface(true);
      setShowThermalCorridors(false);
      setShowScenarioInterventions(false);
    } else if (mapLens === "action") {
      setShowHeat(false);
      setShowCooling(false);
      setShowActionReadiness(true);
      setShowThermalSurface(false);
      setShowThermalCorridors(false);
      setShowScenarioInterventions(false);
    }
  }, [mapLens]);

  useEffect(() => {
    setRenderHeatGeojson(data.heatGeojson);
    setRenderObservedHeatGeojson(data.observedHeatGeojson ?? null);
    setRenderAccessGeojson(data.accessGeojson);
    setRenderFiedlerPartitionGeojson(data.fiedlerPartitionGeojson ?? null);
    setRenderActionReadinessGeojson(data.actionReadinessGeojson ?? null);
    if (!mapReady) return;
    const urls = [
      ["heat", data.overlayAssets?.cheegerUrl],
      ["observedHeat", data.overlayAssets?.observedHeatUrl],
      ["cooling", data.overlayAssets?.coolingAccessUrl],
      ["action", data.overlayAssets?.actionReadinessUrl],
      ["fiedler", data.overlayAssets?.fiedlerPartitionUrl],
    ] as const;
    const availableUrls = urls.filter(([, url]) => Boolean(url));
    if (!availableUrls.length) return;
    const controller = new AbortController();
    const upgradeTimer = window.setTimeout(() => {
      void Promise.all(availableUrls.map(async ([kind, url]) => {
        const response = await fetch(url!, { headers: { Accept: "application/geo+json, application/json" }, signal: controller.signal });
        if (!response.ok) return [kind, null] as const;
        const payload = await response.json() as GeoJsonFeatureCollection;
        const validPayload = payload?.type === "FeatureCollection" && Array.isArray(payload.features) ? payload : null;
        return [kind, validPayload ? clipGeoJsonToBoundary(validPayload, data.boundaryGeojson) : null] as const;
      }))
        .then((results) => results.forEach(([kind, payload]) => {
          if (!payload) return;
          if (kind === "heat") setRenderHeatGeojson(payload);
          if (kind === "observedHeat") setRenderObservedHeatGeojson(payload);
          if (kind === "cooling") setRenderAccessGeojson(payload);
          if (kind === "action") setRenderActionReadinessGeojson(payload);
          if (kind === "fiedler") setRenderFiedlerPartitionGeojson(payload);
        }))
        .catch(() => {
          // The API previews remain valid fallbacks when static assets are unavailable.
        });
    }, 500);
    return () => {
      window.clearTimeout(upgradeTimer);
      controller.abort();
    };
  }, [data.accessGeojson, data.actionReadinessGeojson, data.boundaryGeojson, data.fiedlerPartitionGeojson, data.heatGeojson, data.observedHeatGeojson, data.overlayAssets?.actionReadinessUrl, data.overlayAssets?.cheegerUrl, data.overlayAssets?.coolingAccessUrl, data.overlayAssets?.fiedlerPartitionUrl, data.overlayAssets?.observedHeatUrl, mapReady]);

  useEffect(() => {
    setShowObservedHeat(Boolean(data.observedHeatGeojson?.features.length && !data.thermalSources.some(isPromotedThermalSource)));
  }, [data.cityId, data.observedHeatGeojson?.features.length, data.thermalSources]);
  const { sidebarCollapsed: shellCollapsed } = useAppShellLayout();
  const [debugState, setDebugState] = useState<MapDebugState>({
    heatLayerReady: false,
    coolingLayerReady: false,
    heatVisibility: "unknown",
    coolingVisibility: "unknown",
    scenarioLayerReady: false,
    scenarioVisibility: "unknown",
    heatRenderedCount: 0,
    coolingRenderedCount: 0,
    scenarioRenderedCount: 0,
    severityFilter: "all",
  });

  useEffect(() => {
    if (!mapDebugEnabled) {
      return;
    }
    console.log("[city-heat-map] debug enabled", {
      cityId: data.cityId,
      cityName: data.cityName,
      url: window.location.href,
    });
  }, [data.cityId, data.cityName, mapDebugEnabled]);

  renderCountRef.current += 1;
  if (mapDebugEnabled) {
    console.log("[city-heat-map] render", {
      renderCount: renderCountRef.current,
      fullPageMap,
      mapReady,
      shellCollapsed,
      selectedKey,
      selectedThermalSourceId,
      containerPresent: Boolean(mapContainerRef.current),
      mapPresent: Boolean(mapRef.current),
    });
  }

  const heatEntries = useMemo<OverlayEntry[]>(
    () =>
      data.heatZones.map((overlay) => ({
        key: `heat:${overlay.id}`,
        layer: "heat",
        color: "#b91c1c",
        layerLabel: "Cheeger bottleneck",
        overlay,
      })),
    [data.heatZones],
  );

  const coolingEntries = useMemo<OverlayEntry[]>(
    () =>
      data.accessZones.map((overlay) => ({
        key: `cooling:${overlay.id}`,
        layer: "cooling",
        color: "#0ea5e9",
        layerLabel: "Cooling gap",
        overlay,
      })),
    [data.accessZones],
  );

  const visibleEntries = useMemo(() => {
    const entries = [
      ...(effectiveShowHeat ? heatEntries : []),
      ...(effectiveShowCooling ? coolingEntries : []),
    ];
    return entries.filter((entry) => visibleUnderFilter(entry.overlay, severityFilter));
  }, [coolingEntries, effectiveShowCooling, effectiveShowHeat, heatEntries, severityFilter]);

  const visibleKeys = useMemo(() => new Set(visibleEntries.map((entry) => entry.key)), [visibleEntries]);
  const coolingScoreStatus = data.layerProvenance.find((layer) => layer.id === "cooling-access")?.scoreStatus;
  const coolingScoresAreRanked = useMemo(() => {
    if (coolingScoreStatus) return coolingScoreStatus === "ranked";
    const distinctScores = new Set(coolingEntries.map((entry) => safeToFixed(entry.overlay.score, 6)));
    return distinctScores.size > 1;
  }, [coolingEntries, coolingScoreStatus]);
  const isRankedEntry = (entry: OverlayEntry | null) => {
    if (!entry) return false;
    return entry.layer === "heat" || coolingScoresAreRanked;
  };
  const rankedEntries = useMemo(
    () => visibleEntries
      .filter((entry) => entry.layer === "heat")
      .sort((left, right) => right.overlay.score - left.overlay.score),
    [visibleEntries],
  );
  const coolingPriorityEntries = useMemo(
    () => coolingScoresAreRanked
      ? visibleEntries
        .filter((entry) => entry.layer === "cooling")
        .sort((left, right) => right.overlay.score - left.overlay.score)
      : [],
    [coolingScoresAreRanked, visibleEntries],
  );
  const selectedEntry = visibleEntries.find((entry) => entry.key === selectedKey) ?? rankedEntries[0] ?? visibleEntries[0] ?? null;
  const cityScenarios = useMemo(
    () => (scenarios ?? [])
      .filter((scenario) => scenario.cityId === data.cityId)
      // Historical records are retained for auditability, but the atlas must
      // open on a scenario that can actually be located. Stable input order
      // remains the tie-breaker for equally spatial scenarios.
      .map((scenario, index) => ({ scenario, index, spatialCount: scenarioSpatialActionCount(scenario) }))
      .sort((left, right) => right.spatialCount - left.spatialCount || left.index - right.index)
      .map(({ scenario }) => scenario),
    [data.cityId, scenarios],
  );
  const selectedScenario = useMemo(
    () => cityScenarios.find((scenario) => scenario.id === selectedScenarioId) ?? cityScenarios[0] ?? null,
    [cityScenarios, selectedScenarioId],
  );
  const explicitlySelectedScenario = useMemo(
    () => selectedScenarioId ? cityScenarios.find((scenario) => scenario.id === selectedScenarioId) ?? null : null,
    [cityScenarios, selectedScenarioId],
  );
  // Historical saved scenarios may predate spatial evidence lineage. Build a
  // read-only current preview for the selected budget so the atlas can show
  // exact cells when the city artifact supports them, without mutating the
  // saved record or silently inventing geometry.
  useEffect(() => {
    const controller = new AbortController();
    setSpatialScenarioStatus("loading");
    const budgetUsd = explicitlySelectedScenario?.budgetUsd ?? ATLAS_DEFAULT_SCENARIO_SELECTION.budgetUsd;
    const planningMode = explicitlySelectedScenario?.planningMode ?? ATLAS_DEFAULT_SCENARIO_SELECTION.planningMode;
    const label = explicitlySelectedScenario?.label ?? "Atlas spatial action catalog";
    // The atlas must not depend on durable scenario history being present in
    // a fresh/serverless deployment. Use the selected saved scenario when it
    // exists; otherwise compute the shared full spatial action-catalog preview
    // used to keep atlas and comparison-map action counts aligned.
    void previewWhatIfScenario(data.cityId, budgetUsd, planningMode, { label }, controller.signal)
      .then((preview) => {
        if (controller.signal.aborted) return;
        setSpatialScenario(preview);
        setSpatialScenarioStatus("ready");
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setSpatialScenario(null);
        setSpatialScenarioStatus("unavailable");
      });
    return () => controller.abort();
  }, [data.cityId, explicitlySelectedScenario?.budgetUsd, explicitlySelectedScenario?.id, explicitlySelectedScenario?.label, explicitlySelectedScenario?.planningMode]);
  const selectedProperties = selectedEntry
    ? Object.entries(selectedEntry.overlay.properties ?? {})
        .filter(([, value]) => ["string", "number", "boolean"].includes(typeof value))
        .slice(0, 8)
    : [];
  const researchQueue = rankedEntries.slice(0, 8);
  const highestRankedEntry = researchQueue[0] ?? null;
  const coolingAccessBands = useMemo(() => {
    const bands = new Map<string, { score: number; entries: OverlayEntry[] }>();
    for (const entry of coolingPriorityEntries) {
      const key = safeToFixed(entry.overlay.score, 6);
      const band = bands.get(key) ?? { score: entry.overlay.score, entries: [] };
      band.entries.push(entry);
      bands.set(key, band);
    }
    return [...bands.values()].sort((left, right) => right.score - left.score).slice(0, 4);
  }, [coolingPriorityEntries]);
  const heatVisibleCount = visibleEntries.filter((entry) => entry.layer === "heat").length;
  const coolingVisibleCount = visibleEntries.filter((entry) => entry.layer === "cooling").length;
  const activeThermalSource = data.thermalSources.find((source) => source.id === selectedThermalSourceId) ?? data.thermalSources[0] ?? null;
  const hasPromotedThermalSource = data.thermalSources.some(isPromotedThermalSource);
  const hasPriorityStudyLayers = Boolean(data.heatGeojson?.features.length || data.accessGeojson?.features.length);
  const hasEvidenceStudyLayers = Boolean(hasPromotedThermalSource || data.observedHeatGeojson?.features.length);
  const hasActionStudyLayers = Boolean(data.actionReadinessGeojson?.features.length || cityScenarios.length);
  const thermalOnlyExperience = hasPromotedThermalSource && !hasPriorityStudyLayers;
  const hasReleasedStudyLayers = Boolean(
    data.heatGeojson?.features.length
    || data.accessGeojson?.features.length
    || data.actionReadinessGeojson?.features.length
    || data.fiedlerPartitionGeojson?.features.length
    || hasPromotedThermalSource,
  );
  const atlasTitle = hasPriorityStudyLayers
    ? `${data.cityName} spectral atlas`
    : hasPromotedThermalSource
      ? `${data.cityName} observed thermal atlas`
      : hasReleasedStudyLayers
        ? `${data.cityName} evidence atlas`
        : `${data.cityName} study boundary`;
  const activeThermalTheme = activeThermalSource ? thermalSourceTheme(activeThermalSource.id) : null;
  const liveRefreshIntervalSec = data.liveThermalAdapter.refreshIntervalSec ?? 900;
  const liveRefreshIntervalMinutes = Math.max(1, Math.round(liveRefreshIntervalSec / 60));
  const liveSceneWorking = data.liveThermalAdapter.autoRefreshEnabled && Boolean(data.liveThermalAdapter.latestSceneCapturedAt) && !data.liveThermalAdapter.usingBackupData;
  const liveSceneSummary = data.liveThermalAdapter.usingBackupData
    ? "Cached fallback active"
    : liveSceneWorking
      ? "Live is working"
    : data.liveThermalAdapter.autoRefreshAvailable
      ? "Auto-refresh ready"
      : "Live adapter unavailable";
  const thermalCellCount = activeThermalSource?.surfaceGeojson.features.length ?? 0;
  const thermalCorridorCount = activeThermalSource?.corridorGeojson.features.length ?? 0;
  // Keep the first ranked entry available for the analysis dock, but do not
  // visually select it on the map until a visitor explicitly chooses a cell.
  const selectedFeature = selectedKey && selectedEntry ? overlayFeature(selectedEntry.overlay) : null;
  const selectedEntryIsRanked = isRankedEntry(selectedEntry);
  const selectedConditionClass = selectedEntry && !selectedEntryIsRanked
    ? String(selectedEntry.overlay.properties?.cooling_access_class ?? selectedEntry.overlay.scoreClass).replaceAll("_", " ")
    : selectedEntry?.overlay.scoreClass ?? "Unknown";
  const selectedBounds = featureBounds(selectedFeature);
  const selectedBreakdown = selectedEntry && selectedEntryIsRanked ? interventionValueBreakdown(selectedEntry) : [];
  const selectedMitigations = selectedEntry ? mitigationSuggestions(selectedEntry) : [];
  const selectedScenarioBudget = selectedEntry ? suggestedScenarioBudget(selectedEntry) : 250000;
  const scenarioInterventions = useMemo(
    () => {
      if (selectedScenario) {
        return scenarioInterventionsForScenarioRecord(selectedScenario, heatEntries, coolingEntries, data.bounds);
      }
      return scenarioInterventionsForEntry(selectedEntry, scenarioBudget, scenarioPlanningMode);
    },
    [coolingEntries, data.bounds, heatEntries, selectedEntry, scenarioBudget, scenarioPlanningMode, selectedScenario],
  );
  const displayedScenario = spatialScenario ?? selectedScenario;
  // A saved scenario can predate spatial lineage and still contain a small
  // legacy action list. It is valid for historical review, but it must never
  // become the atlas geometry source while the shared spatial preview is
  // loading; otherwise the atlas can show 3 actions while the scenario page
  // shows the current 11-action spatial catalog. Only a scenario with real
  // target IDs/bounds may be used as a fallback.
  const atlasScenario = spatialScenario ?? (
    // If the preview endpoint is temporarily unavailable, use the first
    // already-loaded spatial scenario from the shared scenarios contract.
    // This keeps the atlas useful without inventing geometry or falling back
    // to a legacy action list that has no target lineage.
    selectedScenario && scenarioSpatialActionCount(selectedScenario) > 0
      ? selectedScenario
      : explicitlySelectedScenario && scenarioSpatialActionCount(explicitlySelectedScenario) > 0
        ? explicitlySelectedScenario
        : null
  );
  const scenarioGrid = useMemo(
    () => buildScenarioInterventionGrid(atlasScenario, renderActionReadinessGeojson),
    [atlasScenario, renderActionReadinessGeojson],
  );
  const scenarioInterventionGridGeojson = scenarioGrid.geojson;
  const scenarioActionMarkersGeojson = useMemo(
    () => buildScenarioActionMarkers(scenarioInterventionGridGeojson, atlasScenario),
    [atlasScenario, scenarioInterventionGridGeojson],
  );
  // Render the same shared scenario marker source as small semantic SVG icons.
  // The marker is the envelope center of matched evidence cells (or a
  // declared target-bounds center), never a guessed parcel or project site.
  const scenarioMapMarkers = useMemo<ScenarioMapMarker[]>(() => {
    if (!atlasScenario) return [];
    return atlasScenario.recommendedActions.flatMap((action, index) => {
      if (action.evidenceMode !== "spectral_action_readiness" || !Array.isArray(action.targetBounds) || action.targetBounds.length !== 4) {
        return [];
      }
      const targetId = String(action.targetId ?? "");
      const matched = scenarioActionMarkersGeojson.features.find((feature) => (
        String(feature.properties?.scenarioTargetId ?? "") === targetId
      ));
      const matchedCoordinates = matched?.geometry?.type === "Point" ? matched.geometry.coordinates : null;
      const [minLng, minLat, maxLng, maxLat] = action.targetBounds;
      const lng = Array.isArray(matchedCoordinates) && typeof matchedCoordinates[0] === "number"
        ? matchedCoordinates[0]
        : (minLng + maxLng) / 2;
      const lat = Array.isArray(matchedCoordinates) && typeof matchedCoordinates[1] === "number"
        ? matchedCoordinates[1]
        : (minLat + maxLat) / 2;
      const properties = matched?.properties ?? {};
      const cellCount = Number(properties.scenarioCellCount ?? 0);
      const geometryStatus = cellCount > 0
        ? `${cellCount} matched evidence cell${cellCount === 1 ? "" : "s"}`
        : "Declared target bounds; exact cell not released";
      const theme = scenarioActionTheme(action);
      return [{
        lng,
        lat,
        kind: theme.kind,
        label: action.name,
        detail: `${atlasScenario.label} · ${action.category}. ${action.rationale}`,
        color: theme.color,
        budgetUsd: Math.max(0, action.allocatedBudgetUsd ?? 0),
        order: index + 1,
        scenarioId: atlasScenario.id,
        scenarioLabel: atlasScenario.label,
        icon: scenarioActionIconKind(theme.kind, action.name),
        emphasis: false,
        evidenceArea: geometryStatus,
      }];
    });
  }, [atlasScenario, scenarioActionMarkersGeojson]);
  // The polygon grid and its action anchors are one source of truth. If a
  // legacy scenario record cannot produce the richer placement objects, keep
  // the semantic marker layer alive from the shared GeoJSON anchors. The
  // anchor collection is authoritative even when an old record contains only
  // a partial marker list; this keeps icon count and grid count identical.
  const sharedScenarioMapMarkers = useMemo<ScenarioMapMarker[]>(() => {
    const sharedMarkers = scenarioActionMarkersGeojson.features.flatMap((feature) => {
      const geometry = feature.geometry;
      if (!geometry || geometry.type !== "Point" || !Array.isArray(geometry.coordinates)) return [];
      const [lng, lat] = geometry.coordinates;
      if (typeof lng !== "number" || typeof lat !== "number") return [];
      const properties = feature.properties ?? {};
      const order = Number(properties.scenarioOrder ?? 0);
      const action = atlasScenario?.recommendedActions.find((_candidate, index) => index + 1 === order);
      const label = String(action?.name ?? properties.scenarioLabel ?? "Cooling intervention");
      const color = String(properties.scenarioColor ?? "#0f766e");
      const theme = action ? scenarioActionTheme(action) : null;
      return [{
        lng,
        lat,
        kind: theme?.kind ?? label,
        label,
        detail: action
          ? `${atlasScenario?.label ?? "Scenario"} · ${action.category}. ${action.rationale}`
          : `${String(properties.scenarioLabel ?? "Scenario")} · matched evidence anchor`,
        color: theme?.color ?? color,
        budgetUsd: Math.max(0, action?.allocatedBudgetUsd ?? 0),
        order,
        scenarioId: String(properties.scenarioId ?? atlasScenario?.id ?? "scenario"),
        scenarioLabel: String(atlasScenario?.label ?? properties.scenarioLabel ?? "Scenario action"),
        icon: scenarioActionIconKind(theme?.kind ?? label, label),
        emphasis: false,
        evidenceArea: properties.scenarioGeometryStatus === "exact_cells"
          ? `${Number(properties.scenarioCellCount ?? 0)} matched evidence cells`
          : "Declared target bounds; exact cells not released",
      } satisfies ScenarioMapMarker];
    });
    return sharedMarkers.length ? sharedMarkers : scenarioMapMarkers;
  }, [atlasScenario, scenarioActionMarkersGeojson, scenarioMapMarkers]);
  const scenarioInfluence = useMemo(
    () => scenarioInfluencePreview(data.heatGeojson as GeoJsonFeatureCollection | null | undefined, scenarioMapMarkers, data.bounds),
    [data.bounds, data.heatGeojson, scenarioMapMarkers],
  );
  const selectedScenarioPlacementNotes = useMemo(
    () => new Map(scenarioMapMarkers.map((marker) => [marker.label, marker.detail])),
    [scenarioMapMarkers],
  );

  useEffect(() => {
    if (selectedScenarioId !== null && !cityScenarios.some((scenario) => scenario.id === selectedScenarioId)) {
      setSelectedScenarioId(cityScenarios[0]?.id ?? null);
    }
  }, [cityScenarios, selectedScenarioId]);
  const sidebarContent = (
    <>
      <div className={`map-legend map-layer-rail${fullPageMap ? " map-layer-rail-fullpage" : ""}`}>
        <div className="map-layer-rail-header">
          <div>
            <h3 className="map-layer-rail-title">{fullPageMap ? "Choose what you see" : thermalOnlyExperience ? "Observed thermal evidence" : "Spectral analysis rail"}</h3>
            <p className="map-layer-rail-subtitle">
              {thermalOnlyExperience
                ? "Explore the released observed thermal surface. Priority and action lenses remain unavailable until their required analytical evidence is registered."
                : fullPageMap
                ? "Turn on the evidence you need. Start with Spectral for the prioritization result; use the other tabs when you want its thermal context, geographic context, or possible actions."
                : "Start with the derived analysis layers, which are ranked by rigorous spectral math, then use the bundled thermal studies as supporting context for why those bottlenecks and cooling gaps appear."}
            </p>
            {!fullPageMap && !thermalOnlyExperience ? (
              <p className="map-layer-summary">
                The primary claim here is the spectral interpretation and prioritization logic. Bundled thermal sources shown here are real repository artifacts, but they support the mathematics rather than replacing it.
              </p>
            ) : null}
          </div>
        </div>

        <div className="map-deck-tabs" aria-label="Atlas control deck">
          <button
            type="button"
            className={activeControlTab === "spectral" ? "active" : ""}
            disabled={!hasPriorityStudyLayers}
            onClick={() => setActiveControlTab("spectral")}
          >
            Spectral
          </button>
          <button
            type="button"
            className={activeControlTab === "thermal" ? "active" : ""}
            onClick={() => setActiveControlTab("thermal")}
          >
            Thermal
          </button>
          <button
            type="button"
            className={activeControlTab === "context" ? "active" : ""}
            onClick={() => setActiveControlTab("context")}
          >
            Context
          </button>
          <button
            type="button"
            className={activeControlTab === "actions" ? "active" : ""}
            disabled={!hasActionStudyLayers}
            onClick={() => setActiveControlTab("actions")}
          >
            Actions
          </button>
        </div>

        <div className="map-deck-panel">
          {activeControlTab === "spectral" ? (
            <>
              <div className="map-layer-section map-layer-section-spectral-priority">
                <div className="map-layer-section-title">Spectral analysis first</div>
                <div className="spectral-priority-card">
                  <strong>Cheeger bottlenecks and cooling gaps are the primary derived outputs; they identify questions for local investigation.</strong>
                  <span>{spectralAnalysisNarrative(data, heatVisibleCount, coolingVisibleCount, severityFilter)}</span>
                </div>
                <div className="map-signal-key" aria-label="Difference between cooling gap and action readiness">
                  <div className="map-signal-key-card cooling-gap">
                    <span className="map-signal-key-icon" aria-hidden="true">↗</span>
                    <div><strong>Cooling gap score</strong><span>One question: “How hard is modeled access to cooling here?”</span></div>
                  </div>
                  <div className="map-signal-key-card action-readiness">
                    <span className="map-signal-key-icon" aria-hidden="true">◎</span>
                    <div><strong>Action Readiness area</strong><span>A combined screen: “Where should we investigate first?”</span></div>
                  </div>
                </div>
                <div className="map-model-summary" aria-label="Mathematical model summary">
                  <div className="map-layer-section-title">Mathematical model</div>
                  <p>City cells become nodes in a weighted graph. Spectral analysis finds weakly connected areas (Cheeger bottlenecks), while a modeled route-to-cooling proxy produces the Cooling Gap score.</p>
                  <p><strong>Action Readiness = 60% normalized heat need + 40% Cooling Gap.</strong> These are screening signals for investigation—not temperature forecasts, causal impact estimates, or guaranteed intervention sites.</p>
                </div>
              </div>

              <div className="map-layer-section">
                <div className="map-layer-section-title">Rigorous math used</div>
                <div className="map-property-list">
                  <div className="map-property-row">
                    <span>Graph lens</span>
                    <strong>Spectral connectivity over the urban surface</strong>
                  </div>
                  <div className="map-property-row">
                    <span>Bottleneck test</span>
                    <strong>Cheeger-style cut logic to expose low-conductance structure in the chosen graph</strong>
                  </div>
                  <div className="map-property-row">
                    <span>Equity layer</span>
                    <strong>Least-cost cooling-access proxy to locate modeled constraints</strong>
                  </div>
                  <div className="map-property-row">
                    <span>Why it matters</span>
                    <strong>Supports transparent investigation and scenario comparison alongside local evidence</strong>
                  </div>
                </div>
                <p className="map-layer-summary">
                  {spectralMathNarrative(heatVisibleCount, coolingVisibleCount)}
                </p>
              </div>

              <div className="map-layer-section">
                <div className="map-layer-section-title">Layer focus mode</div>
                <div className="map-segmented-control" role="group" aria-label="Layer focus mode">
                  <button type="button" className={showHeat && showCooling ? "active" : ""} onClick={() => { setShowHeat(true); setShowCooling(true); }}>Both</button>
                  <button type="button" className={showHeat && !showCooling ? "active" : ""} onClick={() => { setShowHeat(true); setShowCooling(false); }}>Heat Seams</button>
                  <button type="button" className={!showHeat && showCooling ? "active" : ""} onClick={() => { setShowHeat(false); setShowCooling(true); }}>Cooling Gaps</button>
                </div>
                <div className="map-layer-section-title" style={{ marginTop: 14 }}>Observed and derived layers</div>
                {renderObservedHeatGeojson ? (
                  <div className="map-layer-control-row">
                    <label className="map-switch">
                      <input type="checkbox" checked={showObservedHeat} onChange={() => setShowObservedHeat((value) => !value)} />
                      <span>
                        <span className="layer-swatch layer-swatch-thermal" />
                        {hasPromotedThermalSource ? "Observed heat cells" : "Observed heat candidate"} ({renderObservedHeatGeojson.features.length})
                      </span>
                    </label>
                  </div>
                ) : null}
                {renderObservedHeatGeojson && !hasPromotedThermalSource ? (
                  <p className="map-layer-summary">Visible by default because Houston has a review-only observed-derived surface. It covers verified components, not a promoted citywide thermal field.</p>
                ) : null}
                {renderFiedlerPartitionGeojson ? <div className="map-layer-control-row"><label className="map-switch"><input type="checkbox" checked={showFiedlerPartition} onChange={() => setShowFiedlerPartition((value) => !value)} /><span><span className="layer-swatch layer-swatch-cheeger" />Fiedler partition ({data.fullFiedlerPartitionCount ?? renderFiedlerPartitionGeojson.features.length} cells)</span></label><MethodGuideLink guideKey="cheeger" open={openMethodGuide === "cheeger"} onToggle={() => setOpenMethodGuide((current) => current === "cheeger" ? null : "cheeger")} /></div> : null}
                <div className="map-layer-control-row">
                  <label className="map-switch"><input type="checkbox" checked={showHeat} onChange={() => setShowHeat((value) => !value)} /><span><span className="layer-swatch layer-swatch-cheeger" />Cheeger boundary seam <small>({data.fullHeatZoneCount ?? data.heatGeojson?.features.length ?? 0} cells)</small></span></label>
                  <MethodGuideLink guideKey="cheeger" open={openMethodGuide === "cheeger"} onToggle={() => setOpenMethodGuide((current) => current === "cheeger" ? null : "cheeger")} />
                </div>
                <div className="map-slider-control">
                  <span>Heat opacity {Math.round(heatOpacity * 100)}%</span>
                  <input type="range" min="0.1" max="0.9" step="0.02" value={heatOpacity} aria-label="Heat opacity" title="Heat opacity" onChange={(event) => setHeatOpacity(Number(event.target.value))} />
                </div>
                <div className="map-layer-control-row">
                  <label className="map-switch"><input type="checkbox" checked={showCooling} onChange={() => setShowCooling((value) => !value)} /><span><span className="layer-swatch layer-swatch-resistance" />Cooling gap <small>(higher = harder to reach cooling)</small></span></label>
                  <MethodGuideLink guideKey="cooling" open={openMethodGuide === "cooling"} onToggle={() => setOpenMethodGuide((current) => current === "cooling" ? null : "cooling")} />
                </div>
                <div className="map-slider-control">
                  <span>Cooling opacity {Math.round(coolingOpacity * 100)}%</span>
                  <input type="range" min="0.1" max="0.9" step="0.02" value={coolingOpacity} aria-label="Cooling opacity" title="Cooling opacity" onChange={(event) => setCoolingOpacity(Number(event.target.value))} />
                </div>
                {data.heatSinkPointsGeojson?.features?.length ? (
                  <>
                    <div className="map-layer-control-row">
                      <label className="map-switch">
                        <input type="checkbox" checked={showHeatSinkHeatmap} onChange={() => setShowHeatSinkHeatmap((value) => !value)} />
                        <span><span className="layer-swatch layer-swatch-resistance" />Heat-sink passive cooling heatmap</span>
                      </label>
                    </div>
                    {showHeatSinkHeatmap ? (
                      <div className="map-slider-control">
                        <span>Heat-sink heatmap opacity {Math.round(heatSinkOpacity * 100)}%</span>
                        <input type="range" min="0.2" max="0.95" step="0.05" value={heatSinkOpacity} aria-label="Heat-sink heatmap opacity" title="Heat-sink heatmap opacity" onChange={(event) => setHeatSinkOpacity(Number(event.target.value))} />
                      </div>
                    ) : null}
                  </>
                ) : null}
                <div className="map-layer-section-title">Severity filter</div>
                <div className="map-segmented-control">
                  {(["all", "high", "medium", "low"] as SeverityFilter[]).map((filter) => (
                    <button key={filter} type="button" className={severityFilter === filter ? "active" : ""} onClick={() => setSeverityFilter(filter)}>
                      {filter === "all" ? "All" : filter[0].toUpperCase() + filter.slice(1)}
                    </button>
                  ))}
                </div>
                <p className="map-layer-summary">
                  These are the research outputs people act on: where circulation breaks down, where modeled cooling gaps are larger, and where mitigation should be investigated first for the highest return on effort and budget.
                </p>
              </div>
            </>
          ) : null}

          {activeControlTab === "thermal" ? (
            <div className="map-layer-section">
              <div className="map-layer-section-title">{thermalOnlyExperience ? "Released observed thermal evidence" : "Supporting thermal evidence"}</div>
              <div className="map-property-list">
                <div className="map-property-row">
                  <span>Source mode</span>
                  <strong>{hasPromotedThermalSource ? "Bundled study artifacts" : "Observed candidate evidence"}</strong>
                </div>
                <div className="map-property-row">
                  <span>Live adapter</span>
                  <strong>{data.liveThermalAdapter.status}</strong>
                </div>
              </div>
              {renderObservedHeatGeojson && !hasPromotedThermalSource ? (
                <div className="map-layer-control-row">
                  <label className="map-switch">
                    <input type="checkbox" checked={showObservedHeat} onChange={() => setShowObservedHeat((value) => !value)} />
                    <span><span className="layer-swatch layer-swatch-thermal" />Show observed heat candidate ({renderObservedHeatGeojson.features.length} cells)</span>
                  </label>
                  <p className="map-layer-summary">This is source-backed observed-derived evidence for verified components. It is not a citywide ranking or live temperature feed.</p>
                </div>
              ) : null}
              <div className="map-segmented-control">
                {data.thermalSources.map((source) => (
                  <button
                    key={source.id}
                    type="button"
                    className={selectedThermalSourceId === source.id ? "active" : ""}
                    onClick={() => setSelectedThermalSourceId(source.id)}
                  >
                    {source.id === "landsat" ? "Landsat" : source.id === "ecostress" ? "ECOSTRESS" : source.label}
                  </button>
                ))}
              </div>
              {activeThermalSource && activeThermalTheme ? (
                <div className={`thermal-source-callout ${activeThermalTheme.chipClass}`}>
                  <strong>{activeThermalSource.sourceName}</strong>
                  <span>{activeThermalTheme.summary}</span>
                  {activeThermalSource.truthStatus === "observed_plus_modeled" ? (
                    <small>
                      Observed cells: {activeThermalSource.observedCellCount ?? "—"} · Modeled cells: {activeThermalSource.modeledCellCount ?? "—"}
                      {typeof activeThermalSource.validationRmseC === "number" ? ` · Holdout RMSE: ${activeThermalSource.validationRmseC.toFixed(2)}°C` : ""}
                    </small>
                  ) : null}
                </div>
              ) : null}
              <label className="map-switch">
                <input
                  type="checkbox"
                  checked={data.liveThermalAdapter.autoRefreshEnabled}
                  disabled={!data.liveThermalAdapter.autoRefreshAvailable || liveThermalBusy !== null}
                  onChange={async (event) => {
                    const nextChecked = event.target.checked;
                    setLiveThermalBusy(nextChecked ? "enable" : "disable");
                    try {
                      if (nextChecked) {
                        await enableCityLiveThermal(data.cityId);
                      } else {
                        await disableCityLiveThermal(data.cityId);
                      }
                      onMapRefresh();
                    } finally {
                      setLiveThermalBusy(null);
                    }
                  }}
                />
                <span>Auto-refresh live data when configured</span>
              </label>
              <div className="quick-links">
                <button
                  type="button"
                  className="map-toggle"
                  disabled={!data.liveThermalAdapter.autoRefreshAvailable || liveThermalBusy !== null}
                  onClick={async () => {
                    setLiveThermalBusy("refresh");
                    try {
                      await refreshCityLiveThermal(data.cityId);
                      onMapRefresh();
                    } finally {
                      setLiveThermalBusy(null);
                    }
                  }}
                >
                  {liveThermalBusy === "refresh" ? "Refreshing..." : "Refresh now"}
                </button>
              </div>
              <label className="map-switch">
                <input type="checkbox" checked={showThermalSurface} onChange={() => setShowThermalSurface((value) => !value)} />
                <span>{hasPromotedThermalSource ? "Released observed thermal surface" : "Observed candidate surface"}</span>
              </label>
              <label className="map-switch">
                <input type="checkbox" checked={showThermalCorridors} onChange={() => setShowThermalCorridors((value) => !value)} />
                <span>{activeThermalSource ? `${activeThermalSource.sourceName} heat corridors` : "Heat corridors"}</span>
              </label>
              <div className="map-slider-control">
                <span>Thermal opacity {Math.round(thermalOpacity * 100)}%</span>
                  <input type="range" min="0.05" max="0.42" step="0.01" value={thermalOpacity} aria-label="Thermal opacity" title="Thermal opacity" onChange={(event) => setThermalOpacity(Number(event.target.value))} />
              </div>
              {activeThermalSource ? (
                <p className="map-layer-summary">
                  {activeThermalSource.sourceName} by {activeThermalSource.provider}. Resolution {activeThermalSource.resolutionM}m. {thermalOnlyExperience ? "This released observation shows the measured surface pattern within its registered scene footprint." : "This source helps explain the spatial heat pattern behind the derived spectral outputs."} Corridor threshold {safeToFixed(activeThermalSource.thresholdTempC, 1)}°C at the top {Math.round((1 - activeThermalSource.corridorQuantile) * 100)}% hottest cells.
                </p>
              ) : (
                <p className="map-layer-summary">No promoted thermal source is available; any displayed corridor is derived within the registered observed candidate components.</p>
              )}
              <p className="map-layer-summary">
                {data.liveThermalAdapter.headline}
              </p>
              <p className="map-layer-summary">
                {data.liveThermalAdapter.autoRefreshAvailable
                  ? `Background refresh interval: ${liveRefreshIntervalSec}s (${liveRefreshIntervalMinutes} minute${liveRefreshIntervalMinutes === 1 ? "" : "s"}). Last attempt: ${formatLiveTimestamp(data.liveThermalAdapter.lastAttemptedAt)}. Active live surfaces: ${data.liveThermalAdapter.activeSourceCount}.`
                  : "No live adapter config is currently available for this city."}
              </p>
              <p className="map-layer-summary">
                {data.liveThermalAdapter.latestSceneCapturedAt
                  ? `${liveSceneSummary}: ${formatLiveTimestamp(data.liveThermalAdapter.latestSceneCapturedAt)}${data.liveThermalAdapter.latestSourceLabel ? ` from ${data.liveThermalAdapter.latestSourceLabel}` : ""}.`
                  : "The atlas is honest about latency: Landsat and ECOSTRESS scenes are refreshed when new mapped payloads are available, not continuously every second."}
              </p>
            </div>
          ) : null}

          {activeControlTab === "context" ? (
            <>
              <div className="map-layer-section">
                <div className="map-layer-section-title">Core geography</div>
                <label className="map-switch">
                  <input type="checkbox" checked={showStudyArea} onChange={() => setShowStudyArea((value) => !value)} />
                  <span><span className="layer-swatch layer-swatch-study-area" />Study area outline</span>
                </label>
                <label className="map-switch">
                  <input type="checkbox" checked={showBoundary} onChange={() => setShowBoundary((value) => !value)} />
                  <span>Municipal boundary</span>
                </label>
              </div>
              <div className="map-layer-section">
                <div className="map-layer-section-title">Map reading note</div>
                <p className="map-layer-summary">
                  Use this tab when you want the cleanest watch-and-control loop: toggle only the geography scaffolding, then compare it against the active spectral or thermal layer selections.
                </p>
              </div>
            </>
          ) : null}

          {activeControlTab === "actions" ? (
            <div className="map-layer-section">
              <div className="map-layer-section-title">Where should we investigate first?</div>
              <p className="map-layer-summary">
                This layer is a screening signal: it combines greater relative heat need with a larger modeled cooling gap. It identifies areas worth a feasibility conversation—not a project site.
              </p>
              <div className="map-layer-control-row">
                <label className="map-switch"><input type="checkbox" checked={showActionReadiness} onChange={() => { setMapLens("custom"); setShowActionReadiness((value) => !value); }} /><span>Show action-readiness areas</span></label>
                <MethodGuideLink guideKey="interventions" open={openMethodGuide === "interventions"} onToggle={() => setOpenMethodGuide((current) => current === "interventions" ? null : "interventions")} />
              </div>
              <label className="map-switch">
                <input type="checkbox" checked={showScenarioInterventions} onChange={() => { setActiveControlTab("actions"); setShowScenarioInterventions((value) => !value); }} />
                <span>Show scenario intervention grids</span>
              </label>
              <div className="action-readiness-equation" aria-label="Action readiness calculation">
                <div className="action-readiness-equation-title">The map’s screening rule</div>
                <div className="action-readiness-equation-flow">
                  <div className="action-readiness-factor heat"><strong>60%</strong><span>relative heat need</span></div>
                  <span className="action-readiness-operator" aria-hidden="true">+</span>
                  <div className="action-readiness-factor cooling"><strong>40%</strong><span>cooling gap</span></div>
                  <span className="action-readiness-operator" aria-hidden="true">→</span>
                  <div className="action-readiness-factor result"><strong>0–100</strong><span>investigation signal</span></div>
                </div>
                <p>Heat need and cooling gap are normalized within the released city study surface. Higher does not mean “guaranteed impact”; it means the evidence supports checking feasibility sooner.</p>
              </div>
              <div className="map-signal-key map-signal-key-actions" aria-label="Difference between cooling gap and action readiness">
                <div className="map-signal-key-card cooling-gap">
                  <span className="map-signal-key-icon" aria-hidden="true">1</span>
                  <div><strong>Cooling gap score</strong><span>One ingredient: modeled difficulty reaching cooling.</span></div>
                </div>
                <div className="map-signal-key-card action-readiness">
                  <span className="map-signal-key-icon" aria-hidden="true">2</span>
                  <div><strong>Action Readiness area</strong><span>The combined result: heat need + cooling gap.</span></div>
                </div>
              </div>
              <div className="action-readiness-scale" aria-label="Action readiness scale">
                <div><span className="action-readiness-dot low" /><strong>0–49</strong><small>Lower signal</small></div>
                <div><span className="action-readiness-dot medium" /><strong>50–79</strong><small>Investigate next</small></div>
                <div><span className="action-readiness-dot high" /><strong>80–100</strong><small>Investigate first</small></div>
              </div>
              <p className="map-layer-summary">The polygons are study cells, not parcels. They do not identify a tree-planting site, street, owner, design, funding commitment, or predicted temperature reduction.</p>
              <p className="map-layer-summary">Scenario grids are a filtered view of these same evidence cells. If a scenario cannot be matched to a released cell, the atlas leaves it unmapped rather than inventing a location.</p>
              <div className="map-focus-card map-focus-card-spectral">
                <div className="map-insight-head">
                  <div className="truth-badge derived">Zone-level</div>
                  <strong>Ranked recommendation for this evidence area</strong>
                </div>
                {selectedEntry ? (
                  <>
                    <h4>{selectedEntry.overlay.label}</h4>
                    <p className="map-layer-summary">
                      {selectedEntry.layerLabel} is the observed/derived condition being addressed. The ranking below is a planning hypothesis for this zone, not a verified project location or guaranteed temperature reduction.
                    </p>
                    <div className="map-property-list">
                      <div className="map-property-row">
                        <span>Evidence priority</span>
                        <strong>{selectedEntryIsRanked ? `${selectedEntry.overlay.score.toFixed(1)} / 100` : "Flagged; not ranked"}</strong>
                      </div>
                      <div className="map-property-row">
                        <span>Evidence basis</span>
                        <strong>{selectedEntry.layerLabel}</strong>
                      </div>
                    </div>
                    {scenarioInterventions.length ? (
                      <div className="map-property-list map-property-list--scenario-actions">
                        {scenarioInterventions.map((item) => (
                          <div key={`zone-${item.kind}-${item.order}`} className="map-property-row scenario-action-row">
                            <div className="scenario-action-lead">
                              <span className="scenario-action-order">#{item.order}</span>
                              <div className="scenario-action-copy">
                                <strong>{item.label}</strong>
                                <span>{item.detail}</span>
                              </div>
                            </div>
                            <span className="scenario-action-chip derived">Planning hypothesis</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="map-layer-summary">Select a ranked heat or cooling-gap polygon to generate the ranked action set.</p>
                    )}
                    <div className="scenario-comparison-card">
                      <div className="scenario-comparison-head">
                        <strong>Required before site recommendation</strong>
                        <span>Verification gate</span>
                      </div>
                      <p className="scenario-comparison-note">Confirm parcel or street geometry, ownership and permissions, existing canopy or surface condition, utilities and drainage, pedestrian exposure, maintenance capacity, and community priorities. Only then can this zone-level hypothesis become a site-level recommendation.</p>
                    </div>
                  </>
                ) : (
                  <p className="map-layer-summary">Select a ranked heat or cooling-gap polygon to receive a zone-level ranked recommendation.</p>
                )}
              </div>
              <div className="map-layer-section-title">Impact evidence</div>
              <div className="scenario-impact-evidence">
                <div className="scenario-impact-evidence-row">
                  <div><span className="truth-badge derived">Planning</span><strong>Scenario influence</strong></div>
                  <p>Not available until an intervention has verified geometry and a documented modelling method. This view intentionally shows areas to investigate, not a simulated site-level benefit.</p>
                </div>
                <div className="scenario-impact-evidence-row">
                  <div><span className="truth-badge illustrative">Measured</span><strong>Observed impact</strong></div>
                  <p>Not available yet. This requires matched field or satellite observations after implementation.</p>
                </div>
                <div className="scenario-impact-evidence-row">
                  <div><span className="truth-badge illustrative">Causal</span><strong>Attributable effect</strong></div>
                  <p>Not available yet. This requires a pre-registered comparison design, controls, and uncertainty analysis.</p>
                </div>
              </div>
              {cityScenarios.length ? (
                <>
                  <div className="map-layer-section-title">Saved scenarios</div>
                  <div className="map-segmented-control">
                    {cityScenarios.map((scenario) => (
                      <button
                        key={scenario.id}
                        type="button"
                        className={explicitlySelectedScenario?.id === scenario.id ? "active" : ""}
                        onClick={() => setSelectedScenarioId(scenario.id)}
                      >
                        {scenario.label}
                      </button>
                    ))}
                  </div>
                  {selectedScenario ? (
                    <div className="map-focus-card map-focus-card-spectral">
                      <div className="scenario-showcase">
                        <div className="scenario-showcase-copy">
                          <div className="eyebrow">Displayed scenario · map and comparison source</div>
                          <h4>{displayedScenario?.label ?? selectedScenario.label}</h4>
                          <p>{displayedScenario?.summary ?? selectedScenario.summary}</p>
                        </div>
                        <div className="scenario-showcase-meta">
                          <div className={`truth-badge ${displayedScenario?.equityScore !== null && displayedScenario.equityScore >= 70 ? "observed" : displayedScenario?.confidence !== null && (displayedScenario?.confidence ?? 0) >= 0.65 ? "derived" : "estimated"}`}>
                            {(displayedScenario?.planningMode ?? selectedScenario.planningMode).replaceAll("_", " ")}
                          </div>
                          <div className="scenario-mini-stats">
                            <span>{displayedScenario?.recommendedActions.length ?? selectedScenario.recommendedActions.length} actions</span>
                            <span>{displayedScenario?.confidence === null || displayedScenario?.confidence == null ? "Confidence not estimated" : `${Math.round(displayedScenario.confidence * 100)}% confidence`}</span>
                          </div>
                        </div>
                      </div>
                      <div className="scenario-metric-grid">
                        <div className="map-badge">
                          <strong>${(displayedScenario?.budgetUsd ?? selectedScenario.budgetUsd).toLocaleString()}</strong>
                          <p>Scenario budget</p>
                        </div>
                        <div className="map-badge">
                          <strong>{displayedScenario?.estimatedCostUsd == null ? "—" : `$${displayedScenario.estimatedCostUsd.toLocaleString()}`}</strong>
                          <p>Estimated cost</p>
                        </div>
                        <div className="map-badge">
                          <strong>{displayedScenario?.heatReductionC == null ? "—" : `${safeToFixed(displayedScenario.heatReductionC, 1)}°C`}</strong>
                          <p>Planning estimate · unverified</p>
                        </div>
                        <div className="map-badge">
                          <strong>{displayedScenario?.equityScore == null ? "—" : safeToFixed(displayedScenario.equityScore, 1)}</strong>
                          <p>Equity score</p>
                        </div>
                      </div>
                      <div className="scenario-grid-summary">
                        <div>
                          <span className="eyebrow">Atlas placement</span>
                          <strong>{spatialScenarioStatus === "loading" ? "Preparing exact scenario grid…" : scenarioInterventionGridGeojson.features.length ? `${scenarioInterventionGridGeojson.features.length} exact grid cell${scenarioInterventionGridGeojson.features.length === 1 ? "" : "s"} matched` : "No exact grid cells matched"}</strong>
                          <p>{spatialScenarioStatus === "loading" ? "Using the selected budget with the current city evidence package." : scenarioInterventionGridGeojson.features.length ? "These cells are the evidence locations used by this scenario’s mapped actions." : spatialScenarioStatus === "unavailable" ? "The current scenario preview could not be prepared; no location is invented." : scenarioGrid.diagnostics.unmatchedActions.length ? `${scenarioGrid.diagnostics.unmatchedActions.length} action${scenarioGrid.diagnostics.unmatchedActions.length === 1 ? "" : "s"} has no matching released cell geometry; no location is invented.` : "This scenario has no released action-readiness geometry that can be placed on the atlas."}</p>
                        </div>
                        <button type="button" className="button-link" disabled={!scenarioActionMarkersGeojson.features.length} onClick={() => { setShowScenarioInterventions(true); setMapLens("custom"); }}>{showScenarioInterventions ? "Scenario grids visible" : "Show on atlas"}</button>
                      </div>
                      <div className="map-property-list">
                        <div className="map-property-row">
                          <span>Cost method</span>
                          <strong>{selectedScenario.allocationSummary.allocationMethod}</strong>
                        </div>
                        <div className="map-property-row">
                          <span>Evidence</span>
                          <strong>{selectedScenario.evidenceSummary.readinessLabel}</strong>
                        </div>
                        <div className="map-property-row">
                          <span>Benchmark</span>
                          <strong>{selectedScenario.benchmarkSummary.benchmarkLabel}</strong>
                        </div>
                      </div>
                      <div className="scenario-comparison-card">
                        <div className="scenario-comparison-head">
                          <strong>Site validation still required</strong>
                          <span>Scenario package · no mapped sites</span>
                        </div>
                        <p className="scenario-comparison-note">
                          This scenario specifies actions, budget, and planning assumptions—not verified project geometry. Use the action-readiness surface to choose areas to investigate, then validate ownership, site conditions, and community priorities before estimating impact.
                        </p>
                      </div>
                      <div className="map-layer-section-title">Recommended actions</div>
                      <div className="map-property-list map-property-list--scenario-actions">
                        {(displayedScenario ?? selectedScenario).recommendedActions.map((action, index) => (
                          <div key={action.interventionId} className="map-property-row scenario-action-row">
                            <div className="scenario-action-lead">
                              <ScenarioActionIcon kind={action.category} fallbackText={`${action.name} ${action.allocationBasis} ${action.rationale}`} />
                              <span className="scenario-action-order">{index + 1}</span>
                              <div className="scenario-action-copy">
                                <strong>{action.name}</strong>
                                <span>{action.category}</span>
                                <span className="scenario-action-placement-note">{selectedScenarioPlacementNotes.get(action.name) ?? action.rationale}</span>
                              </div>
                            </div>
                            <div className="scenario-action-footer">
                              <span className={`scenario-action-chip ${action.costStatus}`}>{scenarioActionStatusLabel(action.costStatus)}</span>
                              <span className="scenario-action-cost">{scenarioActionCostLabel(action)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </>
              ) : (
                    <>
                      <p className="map-layer-summary">
                        Pick a scenario mode and budget tier to compare an intervention package for the selected evidence area. It is a planning package, not a map of proposed sites: use the action-readiness surface and local validation before locating any project.
                      </p>
                      <div className="map-segmented-control">
                        {[
                          { value: "best_under_budget", label: "Best under budget" },
                          { value: "evidence_first", label: "Evidence first" },
                          { value: "benchmark_share", label: "Benchmark share" },
                          { value: "whole_city_benchmark", label: "Whole-city benchmark" },
                        ].map((item) => (
                          <button
                            key={item.value}
                            type="button"
                            className={scenarioPlanningMode === item.value ? "active" : ""}
                            onClick={() => setScenarioPlanningMode(item.value as PlanningMode)}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                      <div className="map-segmented-control">
                        {[
                          { value: 100000, label: "$100k" },
                          { value: 250000, label: "$250k" },
                          { value: 500000, label: "$500k" },
                        ].map((item) => (
                          <button
                            key={item.value}
                            type="button"
                            className={scenarioBudget === item.value ? "active" : ""}
                            onClick={() => setScenarioBudget(item.value)}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                      <div className="map-property-list">
                        <div className="map-property-row">
                          <span>Current scenario focus</span>
                          <strong>{selectedEntry ? selectedEntry.layerLabel : "Select a bottleneck or cooling zone"}</strong>
                        </div>
                        <div className="map-property-row">
                          <span>Planning mode</span>
                          <strong>{scenarioPlanningMode.replaceAll("_", " ")}</strong>
                        </div>
                        <div className="map-property-row">
                          <span>Action categories</span>
                          <strong>{scenarioInterventions.length}</strong>
                        </div>
                        <div className="map-property-row">
                          <span>Budget tier</span>
                          <strong>${scenarioBudget.toLocaleString()}</strong>
                        </div>
                      </div>
                      <div className="scenario-comparison-card">
                        <div className="scenario-comparison-head">
                          <strong>Site validation still required</strong>
                          <span>Planning package · no mapped sites</span>
                        </div>
                        <p className="scenario-comparison-note">
                          The atlas deliberately does not place these actions at street locations. First use action readiness to investigate an area, then confirm site feasibility and community priorities before estimating benefits.
                        </p>
                      </div>
                      {scenarioInterventions.length ? (
                        <div className="map-focus-card map-focus-card-spectral">
                          <div className="map-insight-head">
                            <div className="truth-badge derived">Derived</div>
                            <strong>Scenario intervention mix</strong>
                          </div>
                          <div className="map-property-list map-property-list--scenario-actions">
                            {scenarioInterventions.map((item) => (
                              <div key={`${item.kind}-${item.order}`} className="map-property-row scenario-action-row">
                                <div className="scenario-action-lead">
                                  <ScenarioActionIcon kind={item.kind} fallbackText={item.label} />
                                  <span className="scenario-action-order">#{item.order}</span>
                                  <div className="scenario-action-copy">
                                    <strong>{item.label}</strong>
                                    <span>{item.detail} Comparative rank #{item.order}; no causal temperature effect is claimed.</span>
                                  </div>
                                </div>
                                <div className="scenario-action-footer">
                                  <span className="scenario-action-chip derived">Planning proxy · site unverified</span>
                                  <span className="scenario-action-cost">Budget ${item.budgetUsd.toLocaleString()}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="map-layer-summary">Select a polygon to generate intervention layers.</p>
                      )}
                    </>
              )}
            </div>
          ) : null}
        </div>
      </div>

      <div className="map-legend">
        <h3>Spectral analysis story</h3>
        <div className="map-focus-card map-focus-card-spectral">
          <div className="map-insight-head">
            <div className="truth-badge derived">Derived</div>
            <strong>Inspectable spectral outputs with explicit mathematical limits</strong>
          </div>
          <p>{spectralAnalysisNarrative(data, heatVisibleCount, coolingVisibleCount, severityFilter)}</p>
          <div className="map-property-list">
            <div className="map-property-row">
              <span>Primary signal</span>
              <strong>Low-conductance features + modeled cooling gaps</strong>
            </div>
            <div className="map-property-row">
              <span>Mathematical basis</span>
              <strong>Spectral ranking + Cheeger-style partition logic</strong>
            </div>
            <div className="map-property-row">
              <span>Use for</span>
              <strong>Targeting mitigation, study, and budget scenarios</strong>
            </div>
          </div>
        </div>
      </div>

      <div className="map-legend">
        <h3>Atlas verification</h3>
        <div className="map-focus-card">
          <div className="map-insight-head">
            <div className="truth-badge observed">Verified</div>
            <strong>Rendered study checks</strong>
          </div>
          <p className="muted">
            This panel shows what the atlas is actually rendering right now, so the map stays interpretable without exposing raw debug language.
          </p>
          <div className="map-property-list">
            <div className="map-property-row">
              <span>Cheeger layer loaded</span>
              <strong>{debugState.heatLayerReady ? "yes" : "no"}</strong>
            </div>
            <div className="map-property-row">
              <span>Cheeger visibility</span>
              <strong>{debugState.heatVisibility}</strong>
            </div>
            <div className="map-property-row">
              <span>Cheeger polygons in viewport</span>
              <strong>{debugState.heatRenderedCount}</strong>
            </div>
            <div className="map-property-row">
              <span>Cooling layer loaded</span>
              <strong>{debugState.coolingLayerReady ? "yes" : "no"}</strong>
            </div>
            <div className="map-property-row">
              <span>Cooling visibility</span>
              <strong>{debugState.coolingVisibility}</strong>
            </div>
            <div className="map-property-row">
              <span>Cooling polygons in viewport</span>
              <strong>{debugState.coolingRenderedCount}</strong>
            </div>
            <div className="map-property-row">
              <span>Scenario layer loaded</span>
              <strong>{debugState.scenarioLayerReady ? "yes" : "no"}</strong>
            </div>
            <div className="map-property-row">
              <span>Scenario visibility</span>
              <strong>{debugState.scenarioVisibility}</strong>
            </div>
            <div className="map-property-row">
              <span>Scenario markers in viewport</span>
              <strong>{debugState.scenarioRenderedCount}</strong>
            </div>
            <div className="map-property-row">
              <span>Active severity band</span>
              <strong>{debugState.severityFilter}</strong>
            </div>
            <div className="map-property-row">
              <span>Cheeger features shown</span>
              <strong>{data.heatZones.length}</strong>
            </div>
            <div className="map-property-row">
              <span>Cooling features shown</span>
              <strong>{data.accessZones.length}</strong>
            </div>
            {data.fullHeatZoneCount !== undefined && data.fullHeatZoneCount > data.heatZones.length ? <div className="map-property-row"><span>Full Cheeger source features</span><strong>{data.fullHeatZoneCount}</strong></div> : null}
            {data.fullAccessZoneCount !== undefined && data.fullAccessZoneCount > data.accessZones.length ? <div className="map-property-row"><span>Full cooling source features</span><strong>{data.fullAccessZoneCount}</strong></div> : null}
          </div>
        </div>
      </div>

      <div className="map-legend">
        <h3>Study area</h3>
        <div className="map-focus-card">
          <div className="map-insight-head">
            <div className="truth-badge observed">Observed</div>
            <strong>{data.cityName} study footprint</strong>
          </div>
          <p>
            {thermalOnlyExperience
              ? "The subtle amber outline shows the registered extent used to orient this released thermal observation."
              : "The subtle amber outline shows the extent of the current study outputs loaded for Cheeger bottlenecks and modeled cooling gaps in this city package."}
          </p>
          <div className="map-property-list">
            <div className="map-property-row">
              <span>Why this matters</span>
              <strong>The overlays are only claimed inside this study area.</strong>
            </div>
          </div>
        </div>
      </div>

      <div className="map-legend">
        <h3>{thermalOnlyExperience ? "Released observed thermal source" : "Supporting thermal source"}</h3>
        {activeThermalSource ? (
          <div className="map-focus-card">
            <div className="map-insight-head">
              <div className="truth-badge observed">Observed</div>
              <strong>{activeThermalSource.sourceName}</strong>
            </div>
            <p>{activeThermalSource.provider} via {activeThermalSource.sensor}</p>
            {activeThermalTheme ? (
              <div className={`thermal-source-callout ${activeThermalTheme.chipClass}`}>
                <strong>{activeThermalTheme.story}</strong>
                <span>{activeThermalTheme.summary}</span>
              </div>
            ) : null}
            <div className="map-property-list">
              <div className="map-property-row">
                <span>Resolution</span>
                <strong>{activeThermalSource.resolutionM} m</strong>
              </div>
              <div className="map-property-row">
                <span>Mean temperature</span>
                <strong>{safeToFixed(activeThermalSource.meanTempC, 1)}°C</strong>
              </div>
              <div className="map-property-row">
                <span>Range</span>
                <strong>{safeToFixed(activeThermalSource.minTempC, 1)}°C to {safeToFixed(activeThermalSource.maxTempC, 1)}°C</strong>
              </div>
              <div className="map-property-row">
                <span>Heat-corridor threshold</span>
                <strong>{safeToFixed(activeThermalSource.thresholdTempC, 1)}°C</strong>
              </div>
            </div>
          </div>
        ) : (
          <p className="muted">No thermal source metadata is currently available.</p>
        )}
      </div>

      <div className="map-legend">
        <h3>Live heat path</h3>
        <div className="map-focus-card">
          <div className="map-insight-head">
            <div className={`truth-badge ${data.liveThermalAdapter.status === "configured" ? "observed" : data.liveThermalAdapter.status === "backup" || data.liveThermalAdapter.status === "planned" ? "estimated" : "illustrative"}`}>
              {data.liveThermalAdapter.status}
            </div>
            <strong>{data.liveThermalAdapter.headline}</strong>
          </div>
          <p>{data.liveThermalAdapter.detail}</p>
          <div className="map-property-list">
            <div className="map-property-row">
              <span>Live status</span>
              <strong>{liveSceneSummary}</strong>
            </div>
            <div className="map-property-row">
              <span>Source mode</span>
              <strong>{data.liveThermalAdapter.usingBackupData ? "cached fallback" : data.liveThermalAdapter.autoRefreshEnabled ? "live" : "bundled"}</strong>
            </div>
            <div className="map-property-row">
              <span>Backup data</span>
              <strong>{data.liveThermalAdapter.backupAvailable ? (data.liveThermalAdapter.usingBackupData ? "active" : "available") : "not configured"}</strong>
            </div>
            <div className="map-property-row">
              <span>Targets</span>
              <strong>{data.liveThermalAdapter.providerTargets.length ? data.liveThermalAdapter.providerTargets.join(", ") : "None configured"}</strong>
            </div>
            <div className="map-property-row">
              <span>Refresh cadence</span>
              <strong>{liveRefreshIntervalSec}s ({liveRefreshIntervalMinutes} min)</strong>
            </div>
            <div className="map-property-row">
              <span>Last live refresh</span>
              <strong>{data.liveThermalAdapter.lastUpdated ?? "No live refresh yet"}</strong>
            </div>
            <div className="map-property-row">
              <span>Last refresh attempt</span>
              <strong>{data.liveThermalAdapter.lastAttemptedAt ?? "No attempt yet"}</strong>
            </div>
            <div className="map-property-row">
              <span>Auto-refresh</span>
              <strong>{data.liveThermalAdapter.autoRefreshEnabled ? "enabled" : data.liveThermalAdapter.autoRefreshAvailable ? "available" : "not configured"}</strong>
            </div>
          </div>
        </div>
      </div>

      <div className="map-legend">
        <h3>Truth mode</h3>
        <div className="map-focus-card">
          <div className={`truth-badge ${data.truthMode.interpretationStatus}`}>
            {truthLabel(data.truthMode.interpretationStatus)}
          </div>
          <p>{data.truthMode.methodology}</p>
          <div className="map-property-list">
            {data.truthMode.notes.map((note) => (
              <div key={note} className="map-property-row map-property-row-note">
                <span>{note}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="map-legend">
        <h3>Legend</h3>
        {data.legend.map((item) => (
          <div key={item.label} className="legend-item">
            <svg className="legend-chip legend-chip-svg" viewBox="0 0 14 14" aria-hidden="true">
              <rect x="0" y="0" width="14" height="14" rx="7" fill={item.color} />
            </svg>
            <div>
              <strong>{item.label}</strong>
              <p>{item.description}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="map-legend">
        <h3>Layer provenance</h3>
        {data.layerProvenance.map((layer) => (
          <div key={layer.id} className="map-focus-card">
            <div className="map-insight-head">
              <div className={`truth-badge ${layer.truthStatus}`}>{truthLabel(layer.truthStatus)}</div>
              <strong>{layer.label}</strong>
            </div>
            <p>{layer.method}</p>
            <div className="map-property-list">
              <div className="map-property-row">
                <span>Source type</span>
                <strong>{layer.sourceType}</strong>
              </div>
              <div className="map-property-row">
                <span>Source file</span>
                <strong>{layer.filePath ?? "None"}</strong>
              </div>
              <div className="map-property-row">
                <span>Primary fields</span>
                <strong>{layer.primaryFields.length ? layer.primaryFields.join(", ") : "None exposed"}</strong>
              </div>
              {layer.scoreStatus ? (
                <div className="map-property-row">
                  <span>Score use</span>
                  <strong>{layer.scoreStatus === "ranked" ? "Ranked within layer" : layer.scoreStatus === "flagged_not_ranked" ? "Flagged, not ranked" : "No score available"}</strong>
                </div>
              ) : null}
            </div>
            {layer.limitations.length ? (
              <div className="map-property-list">
                {layer.limitations.map((item) => (
                  <div key={item} className="map-property-row map-property-row-note">
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ))}
      </div>

    </>
  );

  useEffect(() => {
    if (!data.thermalSources.some((source) => source.id === selectedThermalSourceId) && data.thermalSources[0]?.id) {
      setSelectedThermalSourceId(data.thermalSources[0].id);
    }
  }, [data.thermalSources, selectedThermalSourceId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && fullPageMapRef.current) {
        if (fullPageLayerTrayOpen) {
          setFullPageLayerTrayOpen(false);
          return;
        }
        setFullPageMap(false);
        fullPageMapRef.current = false;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [fullPageLayerTrayOpen]);

  useEffect(() => {
    const enteringFullPageMap = fullPageMap && !fullPageMapRef.current;
    fullPageMapRef.current = fullPageMap;
    document.body.classList.toggle("map-fullpage-lock", fullPageMap);
    if (enteringFullPageMap) {
      setFullPageLayerTrayOpen(false);
    }
    if (mapDebugEnabled) {
      const container = mapContainerRef.current;
      console.log("[city-heat-map] fullscreen state changed", {
        fullPageMap,
        containerWidth: container?.offsetWidth ?? null,
        containerHeight: container?.offsetHeight ?? null,
        mapReady,
        mapPresent: Boolean(mapRef.current),
      });
    }
    return () => {
      if (fullPageMap) {
        document.body.classList.remove("map-fullpage-lock");
      }
    };
  }, [fullPageMap, mapDebugEnabled, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) {
      return;
    }

    // Moving the existing WebGL canvas into the fixed focus surface can leave
    // MapLibre with its former embedded dimensions for a frame (notably in
    // Safari, but also after a desktop layout transition). Retry only after
    // the container has real dimensions, then refit and request a repaint.
    const resize = () => {
      const container = mapContainerRef.current;
      if (!container || container.clientWidth < 2 || container.clientHeight < 2) {
        return;
      }
      try {
        map.resize();
        if (fullPageMap && data.bounds) {
          map.fitBounds(
            [
              [data.bounds.minLng, data.bounds.minLat],
              [data.bounds.maxLng, data.bounds.maxLat],
            ],
            { padding: 56, duration: 0 },
          );
        }
        map.triggerRepaint();
      } catch {
        // Ignore transient resize failures during layout changes.
      }
    };
    const timeoutIds: number[] = [];
    const frameId = window.requestAnimationFrame(() => {
      resize();
      timeoutIds.push(
        window.setTimeout(resize, 80),
        window.setTimeout(resize, 220),
        window.setTimeout(resize, 480),
        window.setTimeout(resize, 900),
      );
    });
    const visualViewport = window.visualViewport;
    visualViewport?.addEventListener("resize", resize);
    window.addEventListener("orientationchange", resize);

    return () => {
      window.cancelAnimationFrame(frameId);
      timeoutIds.forEach((timeoutId) => window.clearTimeout(timeoutId));
      visualViewport?.removeEventListener("resize", resize);
      window.removeEventListener("orientationchange", resize);
    };
  }, [data.bounds, fullPageMap, mapReady]);

  // A MapLibre canvas captures its container dimensions when it is created.
  // Recreate it when crossing the embedded/focus boundary so it is always
  // initialized in its final, visible layout. This is more reliable than
  // moving an already-live WebGL canvas into a fixed modal surface.
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current || !data.bounds) {
      return;
    }

    let disposed = false;
    const bounds = data.bounds;

    void (async () => {
      const maplibregl = await loadMapLibre();
      maplibreRef.current = maplibregl;

      if (disposed || !mapContainerRef.current || mapRef.current) {
        return;
      }

      const map = new maplibregl.Map({
        container: mapContainerRef.current,
        style: {
          version: 8,
          sources: {
            osm: {
              type: "raster",
              tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
              tileSize: 256,
              attribution: "© OpenStreetMap contributors",
            },
          },
          layers: [{ id: "osm", type: "raster", source: "osm" }],
        },
        center: [(bounds.minLng + bounds.maxLng) / 2, (bounds.minLat + bounds.maxLat) / 2],
        zoom: 11,
      });

      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
      map.on("load", () => {
      // A city/lens transition can dispose this map before MapLibre delivers
      // its queued load event. Never mutate a disposed instance: doing so can
      // leave a stale WebGL lifecycle holding the atlas in a frozen state.
      if (disposed || mapRef.current !== map) {
        return;
      }
      if (data.boundaryGeojson) {
        map.addSource("boundary", { type: "geojson", data: data.boundaryGeojson as any });
        map.addLayer({
          id: "boundary-line",
          type: "line",
          source: "boundary",
          paint: {
            "line-color": "#0f172a",
            "line-width": 2,
          },
        });
      }

      const rawStudyArea = (data.studyAreaGeojson ?? data.boundaryGeojson) as any;
      if (rawStudyArea) {
        map.addSource("study-area", { type: "geojson", data: rawStudyArea as any });
        map.addLayer({
          id: "study-area-casing",
          type: "line",
          source: "study-area",
          layout: { visibility: "visible" },
          paint: {
            "line-color": "#ffffff",
            "line-opacity": 0.98,
            "line-width": [
              "interpolate",
              ["linear"],
              ["zoom"],
              8, 6,
              11, 8,
              14, 11,
            ],
          },
        });
        map.addLayer({
          id: "study-area-line",
          type: "line",
          source: "study-area",
          layout: { visibility: "visible" },
          paint: {
            "line-color": "#c2410c",
            "line-opacity": 1,
            "line-width": [
              "interpolate",
              ["linear"],
              ["zoom"],
              8, 3,
              11, 4,
              14, 5.5,
            ],
            "line-dasharray": [3, 1.5],
          },
        });
      }

      for (const thermalSource of data.thermalSources) {
        const theme = thermalSourceTheme(thermalSource.id);
        const fillSourceId = `thermal-source-${thermalSource.id}`;
        const corridorSourceId = `thermal-corridor-source-${thermalSource.id}`;
        map.addSource(fillSourceId, {
          type: "geojson",
          data: thermalSource.surfaceGeojson as any,
        });
        map.addLayer({
          id: `thermal-fill-${thermalSource.id}`,
          type: "fill",
          source: fillSourceId,
          paint: {
            "fill-color": [
              "interpolate",
              ["linear"],
              ["to-number", ["get", "temp_c"]],
              thermalSource.minTempC, theme.rampLow,
              thermalSource.meanTempC, theme.rampMid,
              thermalSource.thresholdTempC, theme.rampHot,
              thermalSource.maxTempC, theme.rampPeak,
            ],
            "fill-opacity": 0.13,
          },
        });
        map.addLayer({
          id: `thermal-line-${thermalSource.id}`,
          type: "line",
          source: fillSourceId,
          paint: {
            "line-color": "rgba(15, 23, 42, 0.34)",
            "line-width": 0.55,
            "line-opacity": 0.7,
          },
        });
        map.addLayer({
          id: `thermal-modeled-outline-${thermalSource.id}`,
          type: "line",
          source: fillSourceId,
          filter: ["==", ["get", "isModeled"], true],
          paint: {
            "line-color": "#111827",
            "line-width": 1.8,
            "line-dasharray": [1.5, 1.5],
            "line-opacity": 0.95,
          },
        });
        map.addSource(corridorSourceId, {
          type: "geojson",
          data: thermalSource.corridorGeojson as any,
        });
        map.addLayer({
          id: `thermal-corridor-fill-${thermalSource.id}`,
          type: "fill",
          source: corridorSourceId,
          paint: {
            "fill-color": theme.corridor,
            "fill-opacity": 0.38,
          },
        });
        map.addLayer({
          id: `thermal-corridor-line-${thermalSource.id}`,
          type: "line",
          source: corridorSourceId,
          paint: {
            "line-color": theme.corridor,
            "line-width": 1.3,
            "line-opacity": 0.92,
          },
        });
      }

      // Advanced layers use the same manifest-driven contract as offline city
      // packages. They start hidden: computationally verified previews must be
      // deliberately enabled and are never presented as observed evidence.
      for (const layer of data.advancedLayers) {
        const sourceId = `advanced-source-${layer.id}`;
        const palette = layer.visualization.palette ?? {};
        const valueKey = layer.visualization.valueKey ?? "category";
        const categoricalExpression: any[] = ["match", ["to-string", ["get", valueKey]]];
        for (const [value, color] of Object.entries(palette)) {
          categoricalExpression.push(value, color);
        }
        categoricalExpression.push(layer.visualization.fallbackColor ?? "#94a3b8");
        map.addSource(sourceId, { type: "geojson", data: layer.geojson as any });
        map.addLayer({
          id: `advanced-fill-${layer.id}`,
          type: "fill",
          source: sourceId,
          layout: { visibility: "none" },
          paint: {
            "fill-color": categoricalExpression as any,
            "fill-opacity": 0.42,
          },
        });
        map.addLayer({
          id: `advanced-line-${layer.id}`,
          type: "line",
          source: sourceId,
          layout: { visibility: "none" },
          paint: { "line-color": "#334155", "line-width": 0.45, "line-opacity": 0.55 },
        });
      }

      if (renderFiedlerPartitionGeojson) {
        map.addSource("fiedler-partition", { type: "geojson", data: renderFiedlerPartitionGeojson as any });
        map.addLayer({
          id: "fiedler-partition-fill",
          type: "fill",
          source: "fiedler-partition",
          layout: { visibility: showFiedlerPartition ? "visible" : "none" },
          paint: {
            "fill-color": ["match", ["to-number", ["get", "fiedlerSide"]], 0, "#14b8a6", 1, "#8b5cf6", "#94a3b8"],
            "fill-opacity": 0.16,
          },
        });
      }

      if (renderHeatGeojson) {
        map.addSource("heat", { type: "geojson", data: renderHeatGeojson as any });
        map.addLayer({
          id: "heat-fill",
          type: "fill",
          source: "heat",
          layout: { visibility: effectiveShowHeat ? "visible" : "none" },
          paint: {
            "fill-color": [
              "interpolate",
              ["linear"],
              ["coalesce", ["to-number", ["get", "priority"]], 0],
              0, "#fee2e2",
              25, "#fca5a5",
              50, "#ef4444",
              75, "#b91c1c",
              100, "#7f1d1d",
            ],
            "fill-opacity": 0.72,
          },
        });
        map.addLayer({
          id: "heat-line",
          type: "line",
          source: "heat",
          layout: { visibility: effectiveShowHeat ? "visible" : "none" },
          paint: {
            "line-color": "#7f1d1d",
            "line-width": 2.4,
          },
        });
      }
      if (renderObservedHeatGeojson) {
        map.addSource("observed-heat", { type: "geojson", data: renderObservedHeatGeojson as any });
        map.addLayer({
          id: "observed-heat-fill",
          type: "fill",
          source: "observed-heat",
          layout: { visibility: effectiveShowThermalSurface && showObservedHeat ? "visible" : "none" },
          paint: {
            "fill-color": ["interpolate", ["linear"], ["coalesce", ["to-number", ["get", "temperatureC"]], ["to-number", ["get", "temp_c"]], 0], 20, "#2563eb", 30, "#facc15", 40, "#dc2626", 50, "#7f1d1d"],
            "fill-opacity": 0.42,
          },
        });
        map.addLayer({
          id: "observed-heat-line",
          type: "line",
          source: "observed-heat",
          layout: { visibility: effectiveShowThermalSurface && showObservedHeat ? "visible" : "none" },
          paint: { "line-color": "rgba(127, 29, 29, 0.55)", "line-width": 0.45 },
        });
      }
      if (renderAccessGeojson) {
        map.addSource("cooling", { type: "geojson", data: renderAccessGeojson as any });
        map.addLayer({
          id: "cooling-fill",
          type: "fill",
          source: "cooling",
          layout: { visibility: effectiveShowCooling ? "visible" : "none" },
          paint: {
            "fill-color": [
              "interpolate",
              ["linear"],
              // `cooling_access` is the canonical constraint domain. The raw
              // `cooling_access_score` is retained only as source evidence and
              // must not override the inverted constraint value.
              ["coalesce", ["to-number", ["get", "cooling_access"]], ["to-number", ["get", "cooling_access_score"]], ["to-number", ["get", "access_score"]], ["to-number", ["get", "score"]], ["-", 100, ["to-number", ["get", "coolingAccessScore"]]], 0],
              0, "#dbeafe",
              20, "#93c5fd",
              40, "#38bdf8",
              60, "#0284c7",
              80, "#0369a1",
              100, "#0c4a6e",
            ],
            "fill-opacity": 0.28,
          },
        });
        map.addLayer({
          id: "cooling-line",
          type: "line",
          source: "cooling",
          layout: { visibility: effectiveShowCooling ? "visible" : "none" },
          paint: {
            "line-color": "#0284c7",
            "line-width": 1.2,
            "line-dasharray": [3, 2],
          },
        });
      }

      if (data.heatSinkPointsGeojson?.features?.length) {
        map.addSource("heat-sink-points", { type: "geojson", data: data.heatSinkPointsGeojson as any });
        map.addLayer({
          id: "heat-sink-heatmap",
          type: "heatmap",
          source: "heat-sink-points",
          layout: { visibility: showHeatSinkHeatmap ? "visible" : "none" },
          paint: {
            "heatmap-weight": [
              "interpolate",
              ["linear"],
              ["coalesce", ["to-number", ["get", "passive_cooling_potential"]], 0],
              15, 0.1,
              50, 0.45,
              75, 0.8,
              95, 1.0,
            ],
            "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 9, 0.9, 13, 1.5],
            "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 9, 20, 12, 34, 14, 48],
            "heatmap-color": [
              "interpolate",
              ["linear"],
              ["heatmap-density"],
              0, "rgba(13, 148, 136, 0)",
              0.25, "rgba(56, 189, 248, 0.55)",
              0.5, "rgba(13, 148, 136, 0.72)",
              0.75, "rgba(5, 150, 105, 0.86)",
              1, "rgba(245, 158, 11, 0.94)",
            ],
            "heatmap-opacity": heatSinkOpacity,
          },
        });
      }

      // This is intentionally an investigation surface, not a set of proposed
      // project sites. `street_intervention_signal` is supplied with the city
      // study cells and represents where the package warrants a feasibility
      // check before any intervention is located or funded.
      // Action readiness is its own registered planning surface. It must not
      // silently inherit the active Cheeger or fine cooling geometry when a
      // city package supplies a dedicated artifact.
      const actionReadinessData = renderActionReadinessGeojson as any;
      if (actionReadinessData) {
        map.addSource("action-readiness", { type: "geojson", data: actionReadinessData as any });
        map.addLayer({
          id: "action-readiness-fill",
          type: "fill",
          source: "action-readiness",
          layout: { visibility: "none" },
          paint: {
            "fill-color": [
              "interpolate", ["linear"],
              ["coalesce", ["to-number", ["get", "street_intervention_signal"]], ["to-number", ["get", "priority"]], 0],
              0, "#fff7ed",
              35, "#fed7aa",
              60, "#fb923c",
              80, "#ea580c",
              100, "#9a3412",
            ],
            "fill-opacity": 0.78,
          },
        });
        map.addLayer({
          id: "action-readiness-line",
          type: "line",
          source: "action-readiness",
          layout: { visibility: "none" },
          paint: { "line-color": "rgba(124, 45, 18, 0.98)", "line-width": 2.1 },
        });
      }

      // Register the shared scenario source before any scenario layer. The
      // source starts empty and is populated by the scenario-grid resolver
      // after the map is ready; registering layers first makes MapLibre reject
      // the overlay while leaving the rest of the atlas usable.
      map.addSource("scenario-interventions", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: [],
        } as any,
      });
      map.addSource("scenario-intervention-markers", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] } as any,
      });

      map.addLayer({
        id: "scenario-interventions-grid-fill",
        type: "fill",
        source: "scenario-interventions",
        layout: { visibility: "none" },
        paint: {
          "fill-color": ["coalesce", ["get", "scenarioColor"], "#0f766e"],
          "fill-opacity": 0.42,
        },
      });
      map.addLayer({
        id: "scenario-interventions-grid-line",
        type: "line",
        source: "scenario-interventions",
        layout: { visibility: "none" },
        paint: {
          "line-color": ["coalesce", ["get", "scenarioColor"], "#0f766e"],
          "line-width": 2.4,
          "line-opacity": 0.96,
        },
      });
      map.addLayer({
        id: "scenario-intervention-marker-circle",
        type: "circle",
        source: "scenario-intervention-markers",
        layout: { visibility: "none" },
        paint: {
          "circle-color": ["coalesce", ["get", "scenarioColor"], "#0f766e"],
          "circle-radius": 15,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2.5,
          "circle-opacity": 0.98,
        },
      });
      map.addLayer({
        id: "scenario-intervention-marker-label",
        type: "symbol",
        source: "scenario-intervention-markers",
        layout: {
          visibility: "none",
          "text-field": ["get", "scenarioMarkerLabel"],
          "text-size": 13,
          "text-font": ["Open Sans Bold"],
          "text-allow-overlap": true,
        },
        paint: {
          "text-color": "#ffffff",
          "text-halo-color": "rgba(15, 23, 42, 0.45)",
          "text-halo-width": 0.8,
        },
      });
      // Native MapLibre glyph fallback: the semantic marker remains visible
      // even if a browser or overlay lifecycle prevents DOM markers from
      // attaching. It uses the exact same action-anchor source and colors.
      map.addLayer({
        id: "scenario-intervention-marker-icon",
        type: "symbol",
        source: "scenario-intervention-markers",
        layout: {
          visibility: "none",
          "text-field": ["get", "scenarioIconGlyph"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 8, 14, 12, 19, 16, 23],
          "text-allow-overlap": true,
          "text-ignore-placement": true,
        },
        paint: {
          "text-color": ["coalesce", ["get", "scenarioColor"], "#0f766e"],
          "text-halo-color": "#ffffff",
          "text-halo-width": 2.2,
          "text-halo-blur": 0.15,
        },
      });

      // Cooling grids can contain tens of thousands of fine cells and are
      // registered after Cheeger for source setup. Keep the semantic stack
      // deterministic so the sparse Cheeger cut cannot disappear beneath
      // cooling linework. Action readiness remains the top planning layer.
      for (const layerId of [
        "cooling-fill",
        "cooling-line",
        "heat-fill",
        "heat-line",
        "action-readiness-fill",
        "action-readiness-line",
        "scenario-interventions-grid-fill",
        "scenario-interventions-grid-line",
        "scenario-intervention-marker-circle",
        "scenario-intervention-marker-label",
        "scenario-intervention-marker-icon",
      ]) {
        if (safeHasLayer(map, layerId)) {
          map.moveLayer(layerId);
        }
      }

      map.addSource("selection", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: [],
        } as any,
      });
      map.addLayer({
        id: "selection-fill",
        type: "fill",
        source: "selection",
        paint: {
          "fill-color": "#f8fafc",
          "fill-opacity": 0.1,
        },
      });
      map.addLayer({
        id: "selection-line",
        type: "line",
        source: "selection",
        paint: {
          "line-color": "#f59e0b",
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            9, 2,
            12, 3,
            15, 4.5,
          ],
          "line-opacity": 0.95,
        },
      });

      map.addLayer({
        id: "scenario-interventions-circle",
        type: "circle",
        source: "scenario-interventions",
        layout: {
          visibility: "none",
        },
        paint: {
          "circle-color": ["coalesce", ["get", "color"], "#0f766e"],
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["coalesce", ["to-number", ["get", "budgetUsd"]], 0],
            100000, 8,
            250000, 10,
            500000, 13,
          ],
          "circle-stroke-width": 2,
          "circle-stroke-color": "#ffffff",
          "circle-opacity": 0.88,
        },
      });
      map.addLayer({
        id: "scenario-interventions-label",
        type: "symbol",
        source: "scenario-interventions",
        layout: {
          visibility: "none",
          "text-field": ["get", "label"],
          "text-size": 11,
          "text-offset": [0, 1.2],
          "text-anchor": "top",
        },
        paint: {
          "text-color": "#102033",
          "text-halo-color": "rgba(255,255,255,0.96)",
          "text-halo-width": 1.2,
        },
      });

      // Edge layers are an orientation aid, not an underlay.  Add them first
      // so they can share sources with every map mode, then move them above
      // thermal and derived fills after all overlays have been registered.
      // Otherwise an opaque/semopaque raster fill can hide the study boundary.
      for (const edgeLayerId of ["study-area-casing", "study-area-line", "boundary-line"]) {
        if (safeHasLayer(map, edgeLayerId)) {
          map.moveLayer(edgeLayerId);
        }
      }

      map.fitBounds(
        [
          [bounds.minLng, bounds.minLat],
          [bounds.maxLng, bounds.maxLat],
        ],
        { padding: 36, duration: 0 },
      );
      setMapReady(true);
      });

      map.on("error", (event: { error?: unknown }) => {
        // Tile failures are non-fatal because the evidence layers are local
        // GeoJSON. Keep them observable in debug mode without allowing a
        // transient raster request to interrupt the atlas lifecycle.
        if (mapDebugEnabled) {
          console.warn("[city-heat-map] MapLibre error", event.error ?? event);
        }
      });

      mapRef.current = map;
      popupRef.current = new maplibregl.Popup({ closeButton: false, closeOnClick: false });
      scenarioHoverPopupRef.current = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 16 });
    })();

    return () => {
      disposed = true;
      setMapReady(false);
      popupRef.current?.remove();
      popupRef.current = null;
      scenarioHoverPopupRef.current?.remove();
      scenarioHoverPopupRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [data.accessGeojson, data.actionReadinessGeojson, data.advancedLayers, data.boundaryGeojson, data.bounds, data.fiedlerPartitionGeojson, data.heatGeojson, data.heatSinkPointsGeojson, data.observedHeatGeojson, data.studyAreaGeojson, data.thermalSources, fullPageMap]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const updateGeoJsonSource = (sourceId: string, payload: GeoJsonFeatureCollection | null) => {
      if (!payload) return;
      const source = map.getSource(sourceId) as GeoJSONSource | undefined;
      source?.setData(payload as any);
    };
    updateGeoJsonSource("heat", renderHeatGeojson);
    updateGeoJsonSource("observed-heat", renderObservedHeatGeojson);
    updateGeoJsonSource("cooling", renderAccessGeojson);
    updateGeoJsonSource("fiedler-partition", renderFiedlerPartitionGeojson);
    updateGeoJsonSource("action-readiness", renderActionReadinessGeojson);
  }, [mapReady, renderAccessGeojson, renderActionReadinessGeojson, renderFiedlerPartitionGeojson, renderHeatGeojson, renderObservedHeatGeojson]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) {
      return;
    }

    const updateLayerVisibility = (layerId: string, visible: boolean) => {
      if (safeHasLayer(map, layerId)) {
        map.setLayoutProperty(layerId, "visibility", visible ? "visible" : "none");
      }
    };

    for (const thermalSource of data.thermalSources) {
      const isActive = thermalSource.id === selectedThermalSourceId;
      updateLayerVisibility(`thermal-fill-${thermalSource.id}`, effectiveShowThermalSurface && isActive);
      updateLayerVisibility(`thermal-line-${thermalSource.id}`, effectiveShowThermalSurface && isActive);
      updateLayerVisibility(`thermal-modeled-outline-${thermalSource.id}`, effectiveShowThermalSurface && isActive);
      updateLayerVisibility(`thermal-corridor-fill-${thermalSource.id}`, effectiveShowThermalCorridors && isActive);
      updateLayerVisibility(`thermal-corridor-line-${thermalSource.id}`, effectiveShowThermalCorridors && isActive);
    }
    for (const layer of data.advancedLayers) {
      updateLayerVisibility(`advanced-fill-${layer.id}`, showSpatialPatterns);
      updateLayerVisibility(`advanced-line-${layer.id}`, showSpatialPatterns);
    }
    updateLayerVisibility("study-area-casing", showStudyArea);
    updateLayerVisibility("study-area-line", showStudyArea);
    updateLayerVisibility("boundary-line", showBoundary);
    updateLayerVisibility("heat-fill", effectiveShowHeat);
    updateLayerVisibility("heat-line", effectiveShowHeat);
    updateLayerVisibility("observed-heat-fill", effectiveShowThermalSurface && showObservedHeat);
    updateLayerVisibility("observed-heat-line", effectiveShowThermalSurface && showObservedHeat);
    updateLayerVisibility("cooling-fill", effectiveShowCooling);
    updateLayerVisibility("cooling-line", effectiveShowCooling);
    updateLayerVisibility("heat-sink-heatmap", showHeatSinkHeatmap);
    updateLayerVisibility("action-readiness-fill", effectiveShowActionReadiness);
    updateLayerVisibility("action-readiness-line", effectiveShowActionReadiness);
    // Visibility is the primary guard, but MapLibre can briefly retain a
    // stale layout state while sources are replaced asynchronously. Keep
    // inactive semantic layers visually inert as a second, city-neutral
    // invariant so an action grid can never leak into Priority/Evidence.
    if (safeHasLayer(map, "action-readiness-fill")) {
      map.setPaintProperty("action-readiness-fill", "fill-opacity", effectiveShowActionReadiness ? 0.78 : 0);
    }
    if (safeHasLayer(map, "action-readiness-line")) {
      map.setPaintProperty("action-readiness-line", "line-opacity", effectiveShowActionReadiness ? 0.98 : 0);
    }
    updateLayerVisibility("fiedler-partition-fill", showFiedlerPartition);
    updateLayerVisibility("scenario-interventions-grid-fill", showScenarioInterventions);
    updateLayerVisibility("scenario-interventions-grid-line", showScenarioInterventions);
    // Semantic SVG DOM markers replace the old numbered circle/label pair.
    // Keep the GeoJSON marker source for hit-test/data continuity, but do not
    // render a second contradictory visual representation.
    updateLayerVisibility("scenario-intervention-marker-circle", false);
    updateLayerVisibility("scenario-intervention-marker-label", false);
    updateLayerVisibility("scenario-intervention-marker-icon", showScenarioInterventions);
    // The package has no verified intervention geometry. The numbered marker
    // is a matched-evidence anchor, never an approved project site.
    updateLayerVisibility("scenario-interventions-circle", false);
  }, [
    data.thermalSources,
    data.advancedLayers,
    mapReady,
    effectiveShowActionReadiness,
    effectiveShowCooling,
    effectiveShowHeat,
    effectiveShowThermalCorridors,
    effectiveShowThermalSurface,
    selectedThermalSourceId,
    mapLens,
    renderActionReadinessGeojson,
    renderAccessGeojson,
    renderHeatGeojson,
    renderObservedHeatGeojson,
    showBoundary,
    showCooling,
    showHeatSinkHeatmap,
    showActionReadiness,
    showFiedlerPartition,
    showHeat,
    showObservedHeat,
    showStudyArea,
    showThermalCorridors,
    showThermalSurface,
    showSpatialPatterns,
    showScenarioInterventions,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) {
      return;
    }

    const source = map.getSource("scenario-interventions") as GeoJSONSource | undefined;
    const markerSource = map.getSource("scenario-intervention-markers") as GeoJSONSource | undefined;
    // These sources have independent render responsibilities. Do not let a
    // transiently missing polygon source suppress the numbered action
    // anchors, or vice versa, after a style/map lifecycle refresh.
    source?.setData(scenarioInterventionGridGeojson as any);
    markerSource?.setData(scenarioActionMarkersGeojson as any);
  }, [mapReady, scenarioActionMarkersGeojson, scenarioInterventionGridGeojson]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) {
      return;
    }
    for (const thermalSource of data.thermalSources) {
      if (safeHasLayer(map, `thermal-fill-${thermalSource.id}`)) {
        map.setPaintProperty(`thermal-fill-${thermalSource.id}`, "fill-opacity", thermalOpacity);
      }
    }
    if (safeHasLayer(map, "heat-fill")) {
      map.setPaintProperty("heat-fill", "fill-opacity", heatOpacity);
    }
    if (safeHasLayer(map, "cooling-fill")) {
      map.setPaintProperty("cooling-fill", "fill-opacity", coolingOpacity);
    }
    if (safeHasLayer(map, "heat-sink-heatmap")) {
      map.setPaintProperty("heat-sink-heatmap", "heatmap-opacity", heatSinkOpacity);
    }
  }, [coolingOpacity, data.thermalSources, heatOpacity, heatSinkOpacity, mapReady, thermalOpacity]);

  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = maplibreRef.current;
    const scenarioPopup = scenarioHoverPopupRef.current;
    if (!map || !mapReady || !maplibregl) {
      return;
    }

    const scaleMarkers = () => {
      const zoom = map.getZoom();
      // MapLibre owns the outer marker transform; scale only the inner visual.
      // Calibrated for city-fit zooms (roughly 8–18). Keep the base marker
      // compact so it fits evidence cells, and avoid hitting the max clamp
      // during ordinary atlas navigation.
      // Map markers must remain legible without becoming map-sized bubbles.
      // City-fit views commonly span zoom 8–18, so keep the visual compact
      // across that range and reserve the larger end for close inspection.
      const scale = Math.max(0.72, Math.min(1.18, 0.72 + (zoom - 8) * 0.055));
      for (const visual of scenarioMarkerElementsRef.current) {
        visual.style.setProperty("--scenario-scale", scale.toFixed(2));
        // Set the complete transform inline as a deliberate last-mile guard
        // against MapLibre/plugin CSS or animation rules overriding the CSS
        // custom property. The map anchor remains untouched.
        visual.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(2)})`;
        // Also resize the actual boxes. This is intentionally redundant with
        // transform: it remains correct if a map stylesheet or animation
        // wins the transform cascade.
        visual.style.setProperty("width", `${Math.round(24 * scale)}px`, "important");
        visual.style.setProperty("height", `${Math.round(24 * scale)}px`, "important");
        const svg = visual.querySelector("svg");
        if (svg instanceof SVGElement) {
          svg.style.setProperty("width", `${Math.round(19 * scale)}px`, "important");
          svg.style.setProperty("height", `${Math.round(19 * scale)}px`, "important");
        }
      }
    };

    for (const marker of scenarioMarkerRefs.current) {
      marker.remove();
    }
    scenarioMarkerRefs.current = [];
    scenarioMarkerElementsRef.current = [];

    // The native MapLibre symbol layer is the canonical atlas renderer. DOM
    // markers remain a defensive fallback only for a style lifecycle in which
    // that layer could not be registered; rendering both creates duplicate
    // glyphs and makes the atlas count disagree with the scenario packet.
    const markersToRender = showScenarioInterventions && !safeHasLayer(map, "scenario-intervention-marker-icon")
      ? sharedScenarioMapMarkers
      : [];
    markersToRender.forEach((markerData, index) => {
      const el = document.createElement("div");
      el.className = `scenario-marker ${markerData.emphasis ? "is-selected" : ""} is-${markerData.icon}`;
      el.style.setProperty("--scenario-color", markerData.color);
      el.style.setProperty("--scenario-scale", "1");
      el.style.setProperty("--scenario-delay", `${(index % 6) * 0.18}s`);
      el.setAttribute("role", "img");
      el.tabIndex = 0;
      el.setAttribute("aria-label", `${markerData.scenarioLabel} ${markerData.label}`);

      const visual = document.createElement("span");
      visual.className = "scenario-marker-visual";

      const icon = document.createElement("span");
      icon.className = `scenario-marker-icon is-${markerData.icon}`;
      // Keep the semantic mark legible at a glance; the intervention color
      // belongs to the line icon, not to an opaque generic bubble.
      icon.style.color = markerData.color;
      appendScenarioIcon(icon, markerData.icon, markerData.label);
      const renderedIcon = icon.querySelector("svg");
      if (renderedIcon instanceof SVGElement) {
        renderedIcon.setAttribute("color", markerData.color);
        renderedIcon.setAttribute("stroke", markerData.color);
      }
      visual.appendChild(icon);

      const connector = document.createElement("span");
      connector.className = "scenario-marker-connector";
      visual.appendChild(connector);

      const hotspot = document.createElement("span");
      hotspot.className = "scenario-marker-hotspot";
      hotspot.setAttribute("aria-hidden", "true");
      visual.appendChild(hotspot);
      el.appendChild(visual);

      const showScenarioPopup = () => {
        if (!scenarioPopup) {
          return;
        }
        const mechanismLabel = scenarioMechanismLabel(markerData.icon, markerData.label);
        const popupContent = document.createElement("div");
        popupContent.className = "scenario-marker-popup";

        const header = document.createElement("div");
        header.className = "scenario-marker-popup-header";

        const headerLabel = document.createElement("div");
        headerLabel.className = "scenario-marker-popup-scenario";
        headerLabel.textContent = shortScenarioLabel(markerData.scenarioLabel);
        header.appendChild(headerLabel);

        const title = document.createElement("div");
        title.className = "scenario-marker-popup-title";
        title.textContent = shortInterventionLabel(markerData.label);
        header.appendChild(title);

        popupContent.appendChild(header);

        const details = document.createElement("div");
        details.className = "scenario-marker-popup-details";

        const whereRow = document.createElement("div");
        whereRow.className = "scenario-marker-popup-row";
        const whereLabel = document.createElement("span");
        whereLabel.className = "scenario-marker-popup-key";
        whereLabel.textContent = "Evidence area";
        whereRow.appendChild(whereLabel);
        const whereValue = document.createElement("span");
        whereValue.className = "scenario-marker-popup-value";
        whereValue.textContent = markerData.evidenceArea ?? "Selected evidence polygon";
        whereRow.appendChild(whereValue);
        details.appendChild(whereRow);

        if (markerData.placementScore) {
          const areaRow = document.createElement("div");
          areaRow.className = "scenario-marker-popup-row";
          const areaLabel = document.createElement("span");
          areaLabel.className = "scenario-marker-popup-key";
          areaLabel.textContent = "Why this polygon";
          areaRow.appendChild(areaLabel);
          const areaValue = document.createElement("span");
          areaValue.className = "scenario-marker-popup-value";
          areaValue.textContent = markerData.placementScore.explanation;
          areaRow.appendChild(areaValue);
          details.appendChild(areaRow);
        }

        const mechanismRow = document.createElement("div");
        mechanismRow.className = "scenario-marker-popup-row";
        const mechanismLabelNode = document.createElement("span");
        mechanismLabelNode.className = "scenario-marker-popup-key";
        mechanismLabelNode.textContent = "Mechanism";
        mechanismRow.appendChild(mechanismLabelNode);
        const mechanismValue = document.createElement("span");
        mechanismValue.className = "scenario-marker-popup-value";
        mechanismValue.textContent = mechanismLabel;
        mechanismRow.appendChild(mechanismValue);
        details.appendChild(mechanismRow);

        popupContent.appendChild(details);

        const body = document.createElement("div");
        body.className = "scenario-marker-popup-body";
        body.textContent = markerData.detail;
        popupContent.appendChild(body);

        const meta = document.createElement("div");
        meta.className = "scenario-marker-popup-meta";
        meta.textContent = "Investigation marker · no intervention site has been verified";
        popupContent.appendChild(meta);

        scenarioPopup
          .setLngLat([markerData.lng, markerData.lat])
          .setDOMContent(popupContent)
          .addTo(map);
      };

      const hideScenarioPopup = () => {
        scenarioPopup?.remove();
      };

      el.addEventListener("mouseenter", showScenarioPopup);
      el.addEventListener("mouseleave", hideScenarioPopup);
      el.addEventListener("focus", showScenarioPopup);
      el.addEventListener("blur", hideScenarioPopup);

      const marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([markerData.lng, markerData.lat])
        .addTo(map);
      scenarioMarkerRefs.current.push(marker);
      scenarioMarkerElementsRef.current.push(visual);
    });

    scaleMarkers();
    map.on("zoom", scaleMarkers);
    map.on("zoomend", scaleMarkers);
    map.on("move", scaleMarkers);

    return () => {
      map.off("zoom", scaleMarkers);
      map.off("zoomend", scaleMarkers);
      map.off("move", scaleMarkers);
      scenarioPopup?.remove();
      for (const marker of scenarioMarkerRefs.current) {
        marker.remove();
      }
      scenarioMarkerRefs.current = [];
      scenarioMarkerElementsRef.current = [];
    };
  }, [mapReady, sharedScenarioMapMarkers, showScenarioInterventions]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !safeHasLayer(map, "selection-line")) {
      return;
    }

    const selectionSource = map.getSource("selection") as GeoJSONSource | undefined;
    if (selectionSource) {
      selectionSource.setData({
        type: "FeatureCollection",
        features: selectedFeature ? [selectedFeature as any] : [],
      } as any);
    }

    if (selectedKey && selectedBounds && previousSelectedKeyRef.current !== selectedKey) {
      map.fitBounds(
        [
          [selectedBounds.minLng, selectedBounds.minLat],
          [selectedBounds.maxLng, selectedBounds.maxLat],
        ],
        { padding: 64, duration: 700, maxZoom: 14.5 },
      );
    }

    previousSelectedKeyRef.current = selectedKey;
  }, [mapReady, selectedBounds, selectedFeature, selectedKey]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) {
      return;
    }

    const applySelectionPaint = () => {
      if (safeHasLayer(map, "heat-line")) {
        map.setPaintProperty("heat-line", "line-width", [
          "case",
          ["==", ["concat", "heat:", ["to-string", ["coalesce", ["id"], ["get", "cell_id"], ["get", "id"]]]], selectedKey ?? ""],
          2.4,
          1,
        ]);
      }
      if (safeHasLayer(map, "cooling-line")) {
        map.setPaintProperty("cooling-line", "line-width", [
          "case",
          ["==", ["concat", "cooling:", ["to-string", ["coalesce", ["id"], ["get", "cell_id"], ["get", "id"]]]], selectedKey ?? ""],
          2.2,
          0.8,
        ]);
      }
    };

    const popup = popupRef.current;

    const onHeatMove = (event: MapMouseEvent & { features?: MapGeoJSONFeature[] }) => {
      const feature = event.features?.[0];
      if (!feature || !popup) {
        return;
      }
      const priority = safeToFixed(Number(feature.properties?.priority ?? 0), 1);
      const priorityClass = String(feature.properties?.priority_class ?? "Bottleneck");
      const reason = Number(priority) >= 70
        ? "Low-conductance seam in the selected graph; a modeled investigation signal, not a measurement of heat accumulation or ventilation failure."
        : Number(priority) >= 40
        ? "Moderate graph disconnection between urban thermal clusters."
        : "Minor structural heat trapping junction.";
      popup
        .setLngLat(event.lngLat)
        .setHTML(`
          <div style="font-family:var(--body-font); max-width: 220px; padding: 2px;">
            <strong style="color:#b91c1c; font-size:13px;">Cheeger Bottleneck (${priority})</strong>
            <div style="font-size:12px; color:#102033; margin-top:3px; font-weight:600;">Class: ${priorityClass}</div>
            ${observedTemperatureMarkup(feature.properties as Record<string, unknown> | undefined)}
            <div style="font-size:11px; color:#405866; margin-top:4px; line-height:1.4;"><strong>Why flagged:</strong> ${reason}</div>
          </div>
        `)
        .addTo(map);
      map.getCanvas().style.cursor = "pointer";
    };

    const onCoolingMove = (event: MapMouseEvent & { features?: MapGeoJSONFeature[] }) => {
      const feature = event.features?.[0];
      if (!feature || !popup) {
        return;
      }
      const accessValue = coolingAccessValue(feature.properties as Record<string, unknown> | undefined);
      const access = accessValue === null ? "Unavailable" : safeToFixed(accessValue, 1);
      const accessClass = String(feature.properties?.access_class ?? "Constrained");
      const reason = accessValue === null
        ? "This cell does not expose a modeled access score in the loaded city evidence package."
        : accessValue >= 70
        ? "High walking resistance, unshaded asphalt barriers, and distance to nearest cooling canopy."
        : accessValue >= 40
        ? "Moderate transit distance and limited tree canopy coverage."
        : "Minor pedestrian cooling impedance relative to green sinks.";
      popup
        .setLngLat(event.lngLat)
        .setHTML(`
          <div style="font-family:var(--body-font); max-width: 220px; padding: 2px;">
            <strong style="color:#0369a1; font-size:13px;">${accessValue === null ? "Cooling gap" : "Cooling gap score"} (${access})</strong>
            <div style="font-size:12px; color:#102033; margin-top:3px; font-weight:600;">Class: ${accessClass}</div>
            ${observedTemperatureMarkup(feature.properties as Record<string, unknown> | undefined)}
            <div style="font-size:11px; color:#405866; margin-top:4px; line-height:1.4;"><strong>How it is calculated:</strong> ${escapePopupText(coolingGapCalculation(feature.properties as Record<string, unknown> | undefined, accessValue))}<br/><br/><strong>How to read it:</strong> ${reason}</div>
          </div>
        `)
        .addTo(map);
      map.getCanvas().style.cursor = "pointer";
    };

    const onLeave = () => {
      popup?.remove();
      map.getCanvas().style.cursor = "";
    };

    const makeThermalMove = (sourceName: string, provider: string) =>
      (event: MapMouseEvent & { features?: MapGeoJSONFeature[] }) => {
        const feature = event.features?.[0];
        if (!feature || !popup) {
          return;
        }
        const temperature = observedTemperatureMarkup(feature.properties as Record<string, unknown> | undefined);
        popup
          .setLngLat(event.lngLat)
          .setHTML(`<div style="font-family:var(--body-font); max-width:240px; padding:2px;"><strong>${sourceName}</strong>${temperature || "<div style=\"font-size:12px; margin-top:5px;\">Temperature unavailable for this cell</div>"}<div style="font-size:11px; color:#405866; margin-top:5px;">Provider: ${provider}</div></div>`)
          .addTo(map);
        map.getCanvas().style.cursor = "pointer";
      };

    const onHeatClick = (event: MapMouseEvent & { features?: MapGeoJSONFeature[] }) => {
      const feature = event.features?.[0];
      if (!feature) return;
      const key = `heat:${String(feature.id ?? feature.properties?.cell_id ?? feature.properties?.id ?? "")}`;
      if (visibleKeys.has(key)) {
        setSelectedActionEvidence(null);
        setSelectedKey(key);
      }
    };

    const onCoolingClick = (event: MapMouseEvent & { features?: MapGeoJSONFeature[] }) => {
      const feature = event.features?.[0];
      if (!feature) return;
      const key = `cooling:${String(feature.id ?? feature.properties?.cell_id ?? feature.properties?.id ?? "")}`;
      if (visibleKeys.has(key)) {
        setSelectedActionEvidence(null);
        setSelectedKey(key);
      }
    };

    const actionEntryForFeature = (feature: MapGeoJSONFeature) => {
      const featureId = String(feature.id ?? feature.properties?.cell_id ?? feature.properties?.id ?? "");
      const entries = [...coolingEntries, ...heatEntries];
      const idMatch = entries.find((entry) => {
        const entryFeature = overlayFeature(entry.overlay);
        const entryId = String(entry.overlay.id ?? entryFeature?.id ?? entryFeature?.properties?.cell_id ?? entryFeature?.properties?.id ?? "");
        return entryId === featureId;
      });
      if (idMatch) return idMatch;

      // The production API assigns stable shared IDs. The centroid fallback
      // makes the interaction resilient to imported city files that preserve
      // geometry but omit those IDs.
      const clickedCentroid = geometryCentroid(feature as unknown as GeoJsonFeature);
      if (!clickedCentroid) return null;
      return entries.find((entry) => {
        const centroid = overlayCentroid(entry.overlay);
        return centroid
          ? distanceSquared(clickedCentroid.lng, clickedCentroid.lat, centroid.lng, centroid.lat) < 1e-10
          : false;
      }) ?? null;
    };

    const onActionReadinessMove = (event: MapMouseEvent & { features?: MapGeoJSONFeature[] }) => {
      const feature = event.features?.[0];
      if (!feature || !popup) return;
      const readinessValue = Number(feature.properties?.street_intervention_signal ?? feature.properties?.priority ?? 0);
      const readiness = safeToFixed(readinessValue, 1);
      const band = actionReadinessBand(readinessValue);
      const method = escapePopupText(actionReadinessMethod(feature.properties as Record<string, unknown> | undefined));
      popup
        .setLngLat(event.lngLat)
        .setHTML(`<div style="font-family:var(--body-font); max-width:290px; padding:2px;"><strong style="color:#0f766e; font-size:14px;">${band.label}</strong><div style="font-size:12px; color:#102033; margin-top:5px;"><strong>Investigation signal:</strong> ${readiness}/100</div><div style="font-size:11px; color:#405866; margin-top:5px; line-height:1.4;"><strong>Calculated from:</strong> ${method}<br/>Higher means “check feasibility sooner,” not “approved project.”<br/><br/><strong>Click the colored cell</strong> to open its evidence details below the map.</div></div>`)
        .addTo(map);
      map.getCanvas().style.cursor = "pointer";
    };

    const onActionReadinessClick = (event: MapMouseEvent & { features?: MapGeoJSONFeature[] }) => {
      const feature = event.features?.[0];
      if (!feature) return;
      const properties = (feature.properties ?? {}) as Record<string, unknown>;
      const cellId = String(feature.id ?? properties.cell_id ?? properties.id ?? "action-cell");
      const rawScore = Number(properties.street_intervention_signal ?? properties.priority ?? 0);
      const score = Number.isFinite(rawScore) ? rawScore : 0;
      const entry = actionEntryForFeature(feature);
      // Action Readiness is a separate derived grid. It may share IDs with a
      // thermal overlay, but it is still the signal the user clicked and must
      // always be the evidence shown below the map.
      setSelectedKey(entry?.key ?? null);
      setSelectedActionEvidence({
        key: `action:${cellId}`,
        cellId,
        score,
        band: actionReadinessBand(score),
        method: actionReadinessMethod(properties),
        properties,
      });
      popup?.remove();
      window.setTimeout(() => {
        if (fullPageMapRef.current) {
          setFullPageLayerTrayOpen(true);
          return;
        }
        mapContainerRef.current?.closest(".map-card")?.querySelector<HTMLElement>(".map-selection-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 0);
    };

    const onScenarioGridMove = (event: MapMouseEvent & { features?: MapGeoJSONFeature[] }) => {
      const feature = event.features?.[0];
      if (!feature || !popup) return;
      const readiness = safeToFixed(Number(feature.properties?.street_intervention_signal ?? feature.properties?.priority ?? 0), 1);
      const label = String(feature.properties?.scenarioLabel ?? "Scenario intervention");
      const scenarioName = String(feature.properties?.scenarioName ?? "Atlas spatial preview");
      const scenarioBudget = Number(feature.properties?.scenarioBudgetUsd);
      const scenarioMode = String(feature.properties?.scenarioPlanningMode ?? "unknown").replaceAll("_", " ");
      const targetId = String(feature.properties?.scenarioTargetId ?? feature.properties?.cell_id ?? feature.id ?? "unavailable");
      const matchMethod = String(feature.properties?.scenarioMatchMethod ?? "target_id");
      popup
        .setLngLat(event.lngLat)
        .setHTML(`<div style="font-family:var(--body-font); max-width:270px; padding:2px;"><strong style="color:#0f766e; font-size:13px;">${label}</strong><div style="font-size:12px; color:#102033; margin-top:4px;">Scenario: ${scenarioName}<br/>Budget: ${Number.isFinite(scenarioBudget) && scenarioBudget > 0 ? `$${scenarioBudget.toLocaleString()}` : "preview"} · ${scenarioMode}</div><div style="font-size:11px; color:#405866; margin-top:4px; line-height:1.4;"><strong>Target:</strong> ${targetId}<br/><strong>Action Readiness:</strong> ${readiness}/100<br/><strong>Matched by:</strong> ${matchMethod === "target_id" ? "target ID" : "validated target bounds"}<br/>This is an evidence-backed investigation area, not an approved project site.</div></div>`)
        .addTo(map);
      map.getCanvas().style.cursor = "pointer";
    };

    const onScenarioMarkerMove = (event: MapMouseEvent & { features?: MapGeoJSONFeature[] }) => {
      const feature = event.features?.[0];
      if (!feature || !popup) return;
      const label = String(feature.properties?.scenarioLabel ?? "Scenario action");
      const scenarioName = String(feature.properties?.scenarioName ?? "Atlas spatial preview");
      const scenarioBudget = Number(feature.properties?.scenarioBudgetUsd);
      const scenarioMode = String(feature.properties?.scenarioPlanningMode ?? "unknown").replaceAll("_", " ");
      const order = String(feature.properties?.scenarioMarkerLabel ?? "—");
      const cells = String(feature.properties?.scenarioCellCount ?? "—");
      const targetId = String(feature.properties?.scenarioTargetId ?? "unavailable");
      const matchMethod = String(feature.properties?.scenarioMatchMethod ?? "target_id");
      const geometryStatus = String(feature.properties?.scenarioGeometryStatus ?? "exact_cells");
      popup
        .setLngLat(event.lngLat)
        .setHTML(`<div style="font-family:var(--body-font); max-width:290px; padding:2px;"><strong style="color:#0f766e; font-size:14px;">${order}. ${label}</strong><div style="font-size:12px; color:#102033; margin-top:5px;">Scenario: ${scenarioName}<br/>Budget: ${Number.isFinite(scenarioBudget) && scenarioBudget > 0 ? `$${scenarioBudget.toLocaleString()}` : "preview"} · ${scenarioMode}<br/>${geometryStatus === "exact_cells" ? "Exact evidence-cell action anchor" : "Validated bounds-only action anchor"}</div><div style="font-size:11px; color:#405866; margin-top:5px; line-height:1.4;"><strong>Matched evidence cells:</strong> ${cells}<br/><strong>Target:</strong> ${targetId}<br/><strong>Spatial basis:</strong> ${matchMethod === "target_id" ? "target ID" : matchMethod === "target_bounds_overlap" ? "validated target bounds" : "declared target bounds"}<br/>This marker identifies an investigation area, not an approved project site.</div></div>`)
        .addTo(map);
      map.getCanvas().style.cursor = "pointer";
    };

    const syncSourceFilter = (sourceLayer: "heat" | "cooling", entries: OverlayEntry[]) => {
      const layerId = sourceLayer === "heat" ? "heat-fill" : "cooling-fill";
      const lineId = sourceLayer === "heat" ? "heat-line" : "cooling-line";
      if (!safeHasLayer(map, layerId)) {
        return;
      }
      const filter = severityFilter === "all"
        ? null
        : ["==", ["downcase", ["to-string", ["get", "severity_bucket"]]], severityFilter];
      map.setFilter(layerId, filter as unknown as FilterSpecification | null);
      if (safeHasLayer(map, lineId)) {
        map.setFilter(lineId, filter as unknown as FilterSpecification | null);
      }
    };

    syncSourceFilter("heat", visibleEntries.filter((entry) => entry.layer === "heat"));
    syncSourceFilter("cooling", visibleEntries.filter((entry) => entry.layer === "cooling"));
    applySelectionPaint();

    if (safeHasLayer(map, "heat-fill")) {
      map.on("mousemove", "heat-fill", onHeatMove);
      map.on("mouseleave", "heat-fill", onLeave);
      map.on("click", "heat-fill", onHeatClick);
    }
    if (safeHasLayer(map, "cooling-fill")) {
      map.on("mousemove", "cooling-fill", onCoolingMove);
      map.on("mouseleave", "cooling-fill", onLeave);
      map.on("click", "cooling-fill", onCoolingClick);
    }
    if (safeHasLayer(map, "action-readiness-fill")) {
      map.on("mousemove", "action-readiness-fill", onActionReadinessMove);
      map.on("mouseleave", "action-readiness-fill", onLeave);
      map.on("click", "action-readiness-fill", onActionReadinessClick);
    }
    if (safeHasLayer(map, "scenario-interventions-grid-fill")) {
      map.on("mousemove", "scenario-interventions-grid-fill", onScenarioGridMove);
      map.on("mouseleave", "scenario-interventions-grid-fill", onLeave);
      map.on("click", "scenario-interventions-grid-fill", onScenarioGridMove);
    }
    if (safeHasLayer(map, "scenario-interventions-grid-line")) {
      map.on("mousemove", "scenario-interventions-grid-line", onScenarioGridMove);
      map.on("mouseleave", "scenario-interventions-grid-line", onLeave);
      map.on("click", "scenario-interventions-grid-line", onScenarioGridMove);
    }
    if (safeHasLayer(map, "scenario-intervention-marker-circle")) {
      map.on("mousemove", "scenario-intervention-marker-circle", onScenarioMarkerMove);
      map.on("mouseleave", "scenario-intervention-marker-circle", onLeave);
      map.on("click", "scenario-intervention-marker-circle", onScenarioMarkerMove);
    }
    if (safeHasLayer(map, "scenario-intervention-marker-label")) {
      map.on("mousemove", "scenario-intervention-marker-label", onScenarioMarkerMove);
      map.on("mouseleave", "scenario-intervention-marker-label", onLeave);
      map.on("click", "scenario-intervention-marker-label", onScenarioMarkerMove);
    }
    if (safeHasLayer(map, "scenario-intervention-marker-icon")) {
      map.on("mousemove", "scenario-intervention-marker-icon", onScenarioMarkerMove);
      map.on("mouseleave", "scenario-intervention-marker-icon", onLeave);
      map.on("click", "scenario-intervention-marker-icon", onScenarioMarkerMove);
    }
    const thermalHandlers = data.thermalSources.map((thermalSource) => ({
      source: thermalSource,
      move: makeThermalMove(thermalSource.sourceName, thermalSource.provider),
    }));
    for (const handler of thermalHandlers) {
      if (safeHasLayer(map, `thermal-fill-${handler.source.id}`)) {
        map.on("mousemove", `thermal-fill-${handler.source.id}`, handler.move);
        map.on("mouseleave", `thermal-fill-${handler.source.id}`, onLeave);
      }
      if (safeHasLayer(map, `thermal-corridor-fill-${handler.source.id}`)) {
        map.on("mousemove", `thermal-corridor-fill-${handler.source.id}`, handler.move);
        map.on("mouseleave", `thermal-corridor-fill-${handler.source.id}`, onLeave);
      }
    }

    return () => {
      if (safeHasLayer(map, "heat-fill")) {
        map.off("mousemove", "heat-fill", onHeatMove);
        map.off("mouseleave", "heat-fill", onLeave);
        map.off("click", "heat-fill", onHeatClick);
      }
      if (safeHasLayer(map, "cooling-fill")) {
        map.off("mousemove", "cooling-fill", onCoolingMove);
        map.off("mouseleave", "cooling-fill", onLeave);
        map.off("click", "cooling-fill", onCoolingClick);
      }
      if (safeHasLayer(map, "action-readiness-fill")) {
        map.off("mousemove", "action-readiness-fill", onActionReadinessMove);
        map.off("mouseleave", "action-readiness-fill", onLeave);
        map.off("click", "action-readiness-fill", onActionReadinessClick);
      }
      if (safeHasLayer(map, "scenario-interventions-grid-fill")) {
        map.off("mousemove", "scenario-interventions-grid-fill", onScenarioGridMove);
        map.off("mouseleave", "scenario-interventions-grid-fill", onLeave);
        map.off("click", "scenario-interventions-grid-fill", onScenarioGridMove);
      }
      if (safeHasLayer(map, "scenario-interventions-grid-line")) {
        map.off("mousemove", "scenario-interventions-grid-line", onScenarioGridMove);
        map.off("mouseleave", "scenario-interventions-grid-line", onLeave);
        map.off("click", "scenario-interventions-grid-line", onScenarioGridMove);
      }
      if (safeHasLayer(map, "scenario-intervention-marker-circle")) {
        map.off("mousemove", "scenario-intervention-marker-circle", onScenarioMarkerMove);
        map.off("mouseleave", "scenario-intervention-marker-circle", onLeave);
        map.off("click", "scenario-intervention-marker-circle", onScenarioMarkerMove);
      }
      if (safeHasLayer(map, "scenario-intervention-marker-label")) {
        map.off("mousemove", "scenario-intervention-marker-label", onScenarioMarkerMove);
        map.off("mouseleave", "scenario-intervention-marker-label", onLeave);
        map.off("click", "scenario-intervention-marker-label", onScenarioMarkerMove);
      }
      if (safeHasLayer(map, "scenario-intervention-marker-icon")) {
        map.off("mousemove", "scenario-intervention-marker-icon", onScenarioMarkerMove);
        map.off("mouseleave", "scenario-intervention-marker-icon", onLeave);
        map.off("click", "scenario-intervention-marker-icon", onScenarioMarkerMove);
      }
      for (const handler of thermalHandlers) {
        if (safeHasLayer(map, `thermal-fill-${handler.source.id}`)) {
          map.off("mousemove", `thermal-fill-${handler.source.id}`, handler.move);
          map.off("mouseleave", `thermal-fill-${handler.source.id}`, onLeave);
        }
        if (safeHasLayer(map, `thermal-corridor-fill-${handler.source.id}`)) {
          map.off("mousemove", `thermal-corridor-fill-${handler.source.id}`, handler.move);
          map.off("mouseleave", `thermal-corridor-fill-${handler.source.id}`, onLeave);
        }
      }
    };
  }, [coolingEntries, data.thermalSources, heatEntries, mapReady, selectedKey, selectedScenario, showCooling, showHeat, visibleEntries, visibleKeys]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !mapDebugEnabled) {
      return;
    }

    const heatLayerReady = safeHasLayer(map, "heat-fill");
    const coolingLayerReady = safeHasLayer(map, "cooling-fill");
    const nativeScenarioLayerReady = safeHasLayer(map, "scenario-intervention-marker-icon");
    const scenarioLayerReady = nativeScenarioLayerReady || scenarioMarkerRefs.current.length > 0;
    const scenarioVisibilityLayer = nativeScenarioLayerReady
      ? "scenario-intervention-marker-icon"
      : "scenario-interventions-circle";
    setDebugState((prev) => {
      const next: MapDebugState = {
        heatLayerReady,
        coolingLayerReady,
        scenarioLayerReady,
        heatVisibility: heatLayerReady ? String(map.getLayoutProperty("heat-fill", "visibility") ?? "visible") : "missing",
        coolingVisibility: coolingLayerReady ? String(map.getLayoutProperty("cooling-fill", "visibility") ?? "visible") : "missing",
        scenarioVisibility: scenarioLayerReady
          ? String(map.getLayoutProperty(scenarioVisibilityLayer, "visibility") ?? "visible")
          : "missing",
        heatRenderedCount: showHeat ? visibleEntries.filter((entry) => entry.layer === "heat").length : 0,
        coolingRenderedCount: showCooling ? visibleEntries.filter((entry) => entry.layer === "cooling").length : 0,
        scenarioRenderedCount: showScenarioInterventions
          ? Math.max(scenarioMarkerRefs.current.length, scenarioActionMarkersGeojson.features.length)
          : 0,
        severityFilter,
      };
      const unchanged =
        prev.heatLayerReady === next.heatLayerReady
        && prev.coolingLayerReady === next.coolingLayerReady
        && prev.scenarioLayerReady === next.scenarioLayerReady
        && prev.heatVisibility === next.heatVisibility
        && prev.coolingVisibility === next.coolingVisibility
        && prev.scenarioVisibility === next.scenarioVisibility
        && prev.heatRenderedCount === next.heatRenderedCount
        && prev.coolingRenderedCount === next.coolingRenderedCount
        && prev.scenarioRenderedCount === next.scenarioRenderedCount
        && prev.severityFilter === next.severityFilter;
      return unchanged ? prev : next;
    });
  }, [
    mapDebugEnabled,
    mapReady,
    scenarioInterventions,
    severityFilter,
    showCooling,
    showHeat,
    showScenarioInterventions,
    visibleEntries,
    scenarioActionMarkersGeojson.features.length,
  ]);

  useEffect(() => {
    const latestSceneCapturedAt = data.liveThermalAdapter.latestSceneCapturedAt ?? null;
    const previousSceneCapturedAt = previousLiveSceneCapturedAtRef.current;
    previousLiveSceneCapturedAtRef.current = latestSceneCapturedAt;

    if (!previousSceneCapturedAt || previousSceneCapturedAt === latestSceneCapturedAt) {
      return;
    }

    setLiveScenePulse(true);
    const timeout = window.setTimeout(() => setLiveScenePulse(false), 2200);
    return () => window.clearTimeout(timeout);
  }, [data.liveThermalAdapter.latestSceneCapturedAt]);

  const viewEntryOnMap = (entry: OverlayEntry) => {
    const map = mapRef.current;
    const bounds = featureBounds(overlayFeature(entry.overlay));
    if (!map || !bounds) return;

    map.fitBounds(
      [
        [bounds.minLng, bounds.minLat],
        [bounds.maxLng, bounds.maxLat],
      ],
      { padding: 64, duration: 700, maxZoom: 14.5 },
    );
  };

  const mapLensLabel = mapLens === "priority"
    ? "Priority view"
    : mapLens === "evidence"
      ? "Observed heat"
      : mapLens === "action"
        ? "Action view"
        : "Custom view";

  const mapUnitGuide = mapLens === "evidence"
    ? {
        title: "Observed heat grid",
        detail: "Each fine square is a satellite observation cell (about 70 m). Colors show observed land-surface temperature.",
        note: "Corridors and priority cells are hidden in this measurement-only view.",
      }
    : mapLens === "priority"
      ? {
          title: "Priority analysis grid",
          detail: "Each outlined area is an aggregated graph cell used to calculate Cheeger bottlenecks and cooling-access priorities.",
          note: "Cells are intentionally coarser and may vary in size; colors show derived priority, not temperature.",
        }
      : mapLens === "action"
        ? {
            title: "Action analysis grid",
            detail: "Orange areas show where the evidence supports an initial feasibility investigation.",
            note: "Darker orange means a stronger investigation signal—not an approved project or guaranteed impact.",
          }
        : {
            title: "Custom map layers",
            detail: "Observed satellite cells and derived graph cells can be shown together.",
            note: "Different grid sizes are expected because they answer different questions.",
          };

  const chooseMapLens = (lens: Exclude<MapLens, "custom">) => {
    setMapLens(lens);
    setShowStudyArea(true);
    // A lens is a decision, not another modal step. Once a person chooses one,
    // return their attention to the map so the changed evidence is immediately
    // visible—particularly on phones, where the tray otherwise covers most of it.
    setFullPageLayerTrayOpen(false);
    if (lens === "priority") {
      setShowHeat(true);
      setShowCooling(true);
      setShowActionReadiness(false);
      setShowThermalSurface(false);
      setShowThermalCorridors(false);
      setShowScenarioInterventions(false);
      return;
    }
    if (lens === "evidence") {
      setShowHeat(false);
      setShowCooling(false);
      setShowActionReadiness(false);
      setShowThermalSurface(true);
      // Observed heat is a measurement view. Corridors are a thresholded,
      // derived interpretation and are enabled only through custom controls.
      setShowThermalCorridors(false);
      setShowScenarioInterventions(false);
      // The former default was intentionally subtle, but it made a full-city
      // thermal study easy to mistake for an unchanged basemap. Preserve a
      // user's stronger setting while ensuring this explicit evidence view is
      // legible at a glance.
      setThermalOpacity((current) => Math.max(current, 0.32));
      return;
    }
    // Action view is intentionally exclusive. Showing the underlying heat and
    // cooling layers here makes the action surface look like the priority view
    // even though it answers a different planning question.
    setShowHeat(false);
    setShowCooling(false);
    setShowActionReadiness(true);
    setShowThermalSurface(false);
    setShowThermalCorridors(false);
    // The action lens answers "what could improve it?", so show the exact
    // scenario grid as soon as the shared preview is ready. If no spatial
    // preview exists, the layer remains empty and the adjacent status text
    // explains why; it never invents a location.
    setShowScenarioInterventions(true);
  };

  const openFocusedMap = (lens: Exclude<MapLens, "custom">) => {
    chooseMapLens(lens);
    setFullPageMap(true);
  };

  const resetMapView = () => {
    // A reset should restore orientation, not silently change the visitor's
    // chosen question/lens. Clear the inspection state and return to the
    // complete governed city extent instead.
    setSelectedKey(null);
    popupRef.current?.remove();
    const map = mapRef.current;
    if (!map || !data.bounds) return;
    map.fitBounds(
      [
        [data.bounds.minLng, data.bounds.minLat],
        [data.bounds.maxLng, data.bounds.maxLat],
      ],
      { padding: fullPageMap ? 56 : 36, duration: 500 },
    );
  };

  const zoomToFitCity = () => {
    popupRef.current?.remove();
    const map = mapRef.current;
    if (!map) return;
    if (selectedBounds) {
      map.fitBounds(
        [
          [selectedBounds.minLng, selectedBounds.minLat],
          [selectedBounds.maxLng, selectedBounds.maxLat],
        ],
        { padding: fullPageMap ? 56 : 36, duration: 600, maxZoom: 15 }
      );
    } else if (data.bounds) {
      map.fitBounds(
        [
          [data.bounds.minLng, data.bounds.minLat],
          [data.bounds.maxLng, data.bounds.maxLat],
        ],
        { padding: fullPageMap ? 56 : 36, duration: 600 }
      );
    }
  };

  // These controls are intentionally different: reset clears inspection state
  // and returns to the governed city extent; fit preserves the selection and
  // zooms to it when one exists. Make that distinction visible in the label.
  const fitMapLabel = selectedBounds ? "Fit selected area" : "Fit city";
  const fitMapAriaLabel = selectedBounds
    ? "Fit the selected area in the map"
    : "Fit the full city in the map";

  const zoomInMap = () => {
    const map = mapRef.current;
    if (!map) return;
    map.zoomIn({ duration: 300 });
  };

  const zoomOutMap = () => {
    const map = mapRef.current;
    if (!map) return;
    map.zoomOut({ duration: 300 });
  };

  const revealSelectedEvidence = () => {
    if (fullPageMap) {
      setFullPageLayerTrayOpen(true);
      return;
    }
    const panel = mapContainerRef.current?.closest(".map-card")?.querySelector<HTMLElement>(".map-selection-panel");
    panel?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <article className={`panel-card map-card map-card-geographic${fullPageMap ? " map-card-fullpage" : ""}`}>
      {fullPageMap ? (
        <div className="map-fullpage-header">
          <div className="map-fullpage-header-content">
            <h2>{atlasTitle}</h2>
            <span className="map-fullpage-hint">The map stays clear by default. Press Esc to close controls, then again to exit.</span>
          </div>
          <div className="map-fullpage-header-actions">
            <button
              type="button"
              className="map-fullpage-reset"
              onClick={resetMapView}
              aria-label="Reset map view to the full city"
              title="Return to the full city and clear the selected area"
            >
              ↺ Reset map
            </button>
            <button
              type="button"
              className="map-fullpage-reset"
              onClick={zoomToFitCity}
              aria-label={fitMapAriaLabel}
              title={selectedBounds ? "Center and zoom on the selected area" : "Center and zoom on the full city"}
            >
              🔍 {fitMapLabel}
            </button>
            <button
              type="button"
              className="map-fullpage-reset"
              onClick={zoomInMap}
              aria-label="Zoom in"
              title="Zoom in"
            >
              +
            </button>
            <button
              type="button"
              className="map-fullpage-reset"
              onClick={zoomOutMap}
              aria-label="Zoom out"
              title="Zoom out"
            >
              −
            </button>
            <button
              type="button"
              className="map-fullpage-layers"
              onClick={() => setFullPageLayerTrayOpen((open) => !open)}
              aria-expanded={fullPageLayerTrayOpen}
              aria-controls="fullpage-map-layers-and-evidence"
            >
              {fullPageLayerTrayOpen ? "Close" : mapLensLabel}
            </button>
            <button
              type="button"
              className="map-fullpage-exit"
              onClick={() => {
                setFullPageMap(false);
              }}
              aria-label="Exit full page map"
            >
              ← Back
            </button>
          </div>
        </div>
      ) : null}
      {fullPageMap && fullPageLayerTrayOpen ? (
        <aside
          id="fullpage-map-layers-and-evidence"
          className="map-sidebar map-sidebar-fullpage-tray"
          aria-label="Layers and evidence"
        >
          <div className="map-sidebar-fullpage-tray-header">
            <div>
              <p className="map-sidebar-fullpage-kicker">One clear question at a time</p>
              <h3>What would you like to see?</h3>
              <p>Choose a view. We keep only the evidence that answers that question on the map.</p>
            </div>
            <button type="button" onClick={() => setFullPageLayerTrayOpen(false)} aria-label="Close layers and evidence">
              Close
            </button>
          </div>
          <div className="map-lens-chooser" role="group" aria-label="Choose a map view">
            <button type="button" disabled={!hasPriorityStudyLayers} className={`map-lens-card${mapLens === "priority" ? " is-active" : ""}`} onClick={() => chooseMapLens("priority")} aria-pressed={mapLens === "priority"}>
              <i className="layer-swatch layer-swatch-cheeger" aria-hidden="true" />
              <span><strong>Where is help needed?</strong><small>Priority + cooling gaps</small></span>
              <b>→</b>
            </button>
            <button type="button" disabled={!hasEvidenceStudyLayers} className={`map-lens-card${mapLens === "evidence" ? " is-active" : ""}`} onClick={() => chooseMapLens("evidence")} aria-pressed={mapLens === "evidence"}>
              <i className="layer-swatch layer-swatch-thermal" aria-hidden="true" />
              <span><strong>What does the satellite see?</strong><small>Observed surface heat only</small></span>
              <b>→</b>
            </button>
            <button type="button" disabled={!hasActionStudyLayers} className={`map-lens-card${mapLens === "action" ? " is-active" : ""}`} onClick={() => chooseMapLens("action")} aria-pressed={mapLens === "action"}>
              <i className="layer-swatch layer-swatch-intervention" aria-hidden="true" />
              <span><strong>What could improve it?</strong><small>Action-readiness areas + next checks</small></span>
              <b>→</b>
            </button>
          </div>
          <details className="map-fullpage-fine-tune">
            <summary>Fine-tune individual layers <span>{mapLens === "custom" ? "Custom" : "Optional"}</span></summary>
            <div className="map-fullpage-layer-quick-controls" role="group" aria-label="Individual map layer controls">
              <label className="map-fullpage-layer-switch"><input type="checkbox" checked={showHeat} onChange={() => { setMapLens("custom"); setShowHeat((value) => !value); }} /><span><i className="layer-swatch layer-swatch-cheeger" />Heat priority <small>derived</small></span></label>
              <label className="map-fullpage-layer-switch"><input type="checkbox" checked={showCooling} onChange={() => { setMapLens("custom"); setShowCooling((value) => !value); }} /><span><i className="layer-swatch layer-swatch-resistance" />Cooling gaps <small>derived</small></span></label>
              {data.heatSinkPointsGeojson?.features?.length ? <label className="map-fullpage-layer-switch"><input type="checkbox" checked={showHeatSinkHeatmap} onChange={() => { setMapLens("custom"); setShowHeatSinkHeatmap((value) => !value); }} /><span><i className="layer-swatch layer-swatch-resistance" />Heat-sink heatmap <small>spectral</small></span></label> : null}
              <label className="map-fullpage-layer-switch"><input type="checkbox" checked={showThermalSurface} onChange={() => { setMapLens("custom"); setShowThermalSurface((value) => !value); }} /><span><i className="layer-swatch layer-swatch-thermal" />Surface heat <small>observed</small></span></label>
              <label className="map-fullpage-layer-switch"><input type="checkbox" checked={showThermalCorridors} onChange={() => { setMapLens("custom"); setShowThermalCorridors((value) => !value); }} /><span><i className="layer-swatch layer-swatch-corridor" />Heat corridors <small>derived threshold</small></span></label>
              {data.advancedLayers.length ? <label className="map-fullpage-layer-switch"><input type="checkbox" checked={showSpatialPatterns} onChange={() => { setMapLens("custom"); setShowSpatialPatterns((value) => !value); }} /><span><i className="layer-swatch layer-swatch-cheeger" />Spatial pattern preview <small>derived · gated</small></span></label> : null}
              <label className="map-fullpage-layer-switch"><input type="checkbox" checked={showActionReadiness} onChange={() => { setMapLens("custom"); setShowActionReadiness((value) => !value); }} /><span><i className="layer-swatch layer-swatch-intervention" />Action readiness <small>derived</small></span></label>
              <label className="map-fullpage-layer-switch"><input type="checkbox" checked={showScenarioInterventions} onChange={() => { setMapLens("custom"); setActiveControlTab("actions"); setShowScenarioInterventions((value) => !value); }} /><span><i className="layer-swatch layer-swatch-intervention" />Scenario grids <small>exact matched cells</small></span></label>
              <label className="map-fullpage-layer-switch"><input type="checkbox" checked={showStudyArea} onChange={() => { setMapLens("custom"); setShowStudyArea((value) => !value); }} /><span><i className="layer-swatch layer-swatch-study-area" />Study edge <small>scope</small></span></label>
            </div>
          </details>
          {selectedActionEvidence ? (
            <section className="map-fullpage-selected-evidence" aria-label="Selected Action Readiness evidence">
              <span className="eyebrow">Action Readiness evidence</span>
              <h4>{selectedActionEvidence.band.label}</h4>
              <p>This cell is a model-derived investigation signal—not an approved project, site recommendation, or impact forecast.</p>
              <div className="map-fullpage-selected-evidence-metrics">
                <span><b>{safeToFixed(selectedActionEvidence.score, 1)}</b> / 100 signal</span>
                <span>Cell {selectedActionEvidence.cellId}</span>
              </div>
              <p className="map-fullpage-selected-evidence-why"><strong>How it was calculated:</strong> {selectedActionEvidence.method}. Higher values mean the evidence supports checking feasibility sooner.</p>
            </section>
          ) : selectedEntry ? (
            <section className="map-fullpage-selected-evidence" aria-label="Selected evidence">
              <span className="eyebrow">Selected evidence</span>
              <h4>{selectedEntry.overlay.label}</h4>
              <p>{overlayNarrative(selectedEntry, selectedEntryIsRanked)}</p>
              <div className="map-fullpage-selected-evidence-metrics">
                <span><b>{selectedEntryIsRanked ? safeToFixed(selectedEntry.overlay.score, 1) : "Flagged"}</b>{selectedEntryIsRanked ? " priority" : " condition"}</span>
                <span>{selectedEntry.layerLabel}</span>
              </div>
              <p className="map-fullpage-selected-evidence-why"><strong>Why it matters:</strong> {plainMathExplanation(selectedEntry, selectedEntryIsRanked)}</p>
              {selectedMitigations.length ? (
                <div className="mitigation-strip">
                  {selectedMitigations.map((item) => (
                    <Link
                      key={item}
                      to="/scenarios"
                      search={{ cityId: data.cityId, budgetUsd: selectedScenarioBudget, focus: item, sourceLayer: selectedEntry.layerLabel, selectedLabel: selectedEntry.overlay.label, selectedTargetId: overlaySourceTargetId(selectedEntry) }}
                      className="mitigation-chip"
                    >
                      {item}
                    </Link>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}
          <details className="map-fullpage-research-details">
            <summary>Research details &amp; sources</summary>
            <div className="map-fullpage-research-content">{sidebarContent}</div>
          </details>
        </aside>
      ) : null}
      <div className="map-header">
        <div>
          <h2>{atlasTitle}</h2>
          <p>{data.narrative}</p>
        </div>
        <div className="map-pill-cluster">
          <div className="map-pill">{hasReleasedStudyLayers ? `${data.artifactPaths.length} verified artifact${data.artifactPaths.length === 1 ? "" : "s"}` : "Verified boundary"}</div>
          {hasReleasedStudyLayers ? <div className={`map-pill live-thermal-pill ${liveThermalStatusTone(data.liveThermalAdapter.status)} ${liveScenePulse ? "is-live" : ""}`}>
            <strong>{`${liveThermalStatusLabel(data.liveThermalAdapter.status)}${liveSceneWorking ? " · Live is working" : data.liveThermalAdapter.usingBackupData ? " · Cached fallback" : ""}`}</strong>
            <span>
              {data.liveThermalAdapter.latestSceneCapturedAt
                ? `${data.liveThermalAdapter.latestSourceLabel ?? "Latest scene"} observed ${formatLiveTimestamp(data.liveThermalAdapter.latestSceneCapturedAt)}`
                : data.liveThermalAdapter.lastUpdated
                  ? `Last adapter refresh ${formatLiveTimestamp(data.liveThermalAdapter.lastUpdated)}`
                  : "Showing bundled study layers until a live adapter is configured"}
            </span>
          </div> : null}
          {showScenarioInterventions ? (
            <div className="map-live-placement-note">
              <span className="map-live-placement-dot" aria-hidden="true" />
              <span>
                {spatialScenarioStatus === "loading"
                  ? "Preparing the selected scenario’s exact evidence cells…"
                  : scenarioActionMarkersGeojson.features.length
                    ? `${scenarioActionMarkersGeojson.features.length} spatially eligible scenario action${scenarioActionMarkersGeojson.features.length === 1 ? "" : "s"} shown; ${scenarioInterventionGridGeojson.features.length} supporting cell${scenarioInterventionGridGeojson.features.length === 1 ? "" : "s"} are exact matches, and the rest are bounds-only anchors.`
                  : spatialScenarioStatus === "unavailable"
                    ? "The scenario preview is unavailable, so no location has been invented."
                    : scenarioGrid.diagnostics.unmatchedActions.length
                      ? "The selected scenario has no matching released cells; no location has been invented."
                      : "Select a budget scenario with released action-readiness evidence to highlight its exact matched grid cells."}
              </span>
            </div>
          ) : null}
          {showScenarioInterventions && displayedScenario ? (
            <div className="map-pill scenario-sync-pill" aria-live="polite">
              <strong>Displayed scenario: {displayedScenario.label}</strong>
              <span>${displayedScenario.budgetUsd.toLocaleString()} · {displayedScenario.planningMode.replaceAll("_", " ")}</span>
            </div>
          ) : null}
        </div>
      </div>

      <details className="map-evidence-note">
        <summary>
          <span className={`truth-badge ${data.truthMode.interpretationStatus}`}>
            {truthLabel(data.truthMode.interpretationStatus)}
          </span>
          <span><strong>How to read this atlas</strong><small>Methods, evidence status, and limits</small></span>
        </summary>
        <div className="truth-banner">
          <div className={`truth-badge ${data.truthMode.interpretationStatus}`}>
            {truthLabel(data.truthMode.interpretationStatus)}
          </div>
          <div className="truth-copy">
            <strong>{data.truthMode.headline}{hasReleasedStudyLayers ? " The emphasis is on inspectable spectral mathematics alongside sensor imagery and local interpretation." : " This boundary provides study orientation only; no local heat or priority finding is implied."}</strong>
            <p>{data.truthMode.caution}</p>
          </div>
        </div>
      </details>

      <div className={`map-layout ${shellCollapsed ? "map-layout-shell-collapsed" : ""}${fullPageMap ? " map-layout-fullpage" : ""}`}>
        <div className={`map-main-column ${shellCollapsed ? "map-main-column-shell-collapsed" : ""}${fullPageMap ? " map-main-column-fullpage" : ""}`}>
          {hasReleasedStudyLayers ? <>
          <section className="map-mobile-launchpad" aria-label="Explore the city map">
            <div>
              <p className="map-mobile-launchpad-kicker">Explore the map</p>
              <h3>Start with one clear question.</h3>
              <p>The map opens first. Details appear only when you ask for them.</p>
            </div>
            <div className="map-mobile-lens-actions">
              <button type="button" disabled={!hasPriorityStudyLayers} className="map-mobile-lens is-priority" onClick={() => openFocusedMap("priority")}>
                <span aria-hidden="true">1</span>
                <strong>Where is help needed?</strong>
                <small>Heat priorities and cooling gaps</small>
              </button>
              <button type="button" disabled={!hasEvidenceStudyLayers} className="map-mobile-lens is-evidence" onClick={() => openFocusedMap("evidence")}>
                <span aria-hidden="true">2</span>
                <strong>What does the satellite see?</strong>
                <small>Observed surface heat only</small>
              </button>
              <button type="button" disabled={!hasActionStudyLayers} className="map-mobile-lens is-action" onClick={() => openFocusedMap("action")}>
                <span aria-hidden="true">3</span>
                <strong>What could improve it?</strong>
                <small>Priorities with possible actions</small>
              </button>
            </div>
          </section>
          <div className="map-inline-controls">
            <section className="map-question-bar" aria-label="Choose an atlas question">
              <div className="map-question-bar-copy">
                <span className="eyebrow">Choose one question</span>
                <strong>What do you need to understand first?</strong>
              </div>
              <div className="map-question-choices" role="group" aria-label="Atlas views">
                <button type="button" disabled={!hasPriorityStudyLayers} className={mapLens === "priority" ? "active" : ""} onClick={() => chooseMapLens("priority")} aria-pressed={mapLens === "priority"}>Where is help needed?</button>
                <button type="button" disabled={!hasEvidenceStudyLayers} className={mapLens === "evidence" ? "active" : ""} onClick={() => chooseMapLens("evidence")} aria-pressed={mapLens === "evidence"}>What does the evidence show?</button>
                <button type="button" disabled={!hasActionStudyLayers} className={mapLens === "action" ? "active" : ""} onClick={() => chooseMapLens("action")} aria-pressed={mapLens === "action"}>What could improve it?</button>
              </div>
              <button
                type="button"
                className="map-toggle map-question-expand"
                onClick={() => {
                  if (mapDebugEnabled) {
                    const container = mapContainerRef.current;
                    console.log("[city-heat-map] fullscreen toggle clicked", {
                      currentFullPageMap: fullPageMap,
                      nextFullPageMap: true,
                      mapReady,
                      containerWidth: container?.offsetWidth ?? null,
                      containerHeight: container?.offsetHeight ?? null,
                      mapPresent: Boolean(mapRef.current),
                    });
                  }
                  // This control is only rendered outside focus mode. Entering
                  // explicitly (rather than toggling) prevents a duplicate
                  // browser click from immediately undoing the transition.
                  setFullPageLayerTrayOpen(false);
                  setFullPageMap(true);
                }}
                aria-label={fullPageMap ? "Exit full page map" : "Open full page map"}
              >
                {fullPageMap ? "Back to page" : "Focus map"}
              </button>
            </section>

            <details className="map-atlas-pulse">
              <summary><span>Atlas pulse</span><small>Counts, filters, and map utilities</small></summary>
              <div className="map-toolbar map-toolbar-inline">
                <div className="map-control-group">
                  <button
                    type="button"
                    className="map-toggle active"
                    onClick={resetMapView}
                    title="Clear the selected area and return to the full city"
                  >
                    Reset map
                  </button>
                  <button
                    type="button"
                    className="map-toggle"
                    onClick={zoomToFitCity}
                    aria-label={fitMapAriaLabel}
                    title={selectedBounds ? "Center and zoom on the selected area" : "Center and zoom on the full city"}
                  >
                    🔍 {fitMapLabel}
                  </button>
                  <button
                    type="button"
                    className="map-toggle"
                    onClick={zoomInMap}
                    aria-label="Zoom in"
                  >
                    + Zoom in
                  </button>
                  <button
                    type="button"
                    className="map-toggle"
                    onClick={zoomOutMap}
                    aria-label="Zoom out"
                  >
                    − Zoom out
                  </button>
                  <button type="button" className="map-toggle" onClick={() => setSelectedKey(null)}>
                    Clear selection
                  </button>
                </div>
              </div>
              <div className="district-grid district-grid-inline">
              <div className="map-badge">
                <strong>{thermalCellCount}</strong>
                <p>thermal study cells</p>
              </div>
              <div className="map-badge">
                <strong>{thermalCorridorCount}</strong>
                <p>heat-corridor cells</p>
              </div>
              <div className="map-badge">
                <strong>{heatVisibleCount}</strong>
                <p>visible heat traps</p>
              </div>
              <div className="map-badge">
                <strong>{coolingVisibleCount}</strong>
                <p>visible cooling gaps</p>
              </div>
              <div className="map-badge">
                <strong>{selectedEntry ? selectedEntryIsRanked ? safeToFixed(selectedEntry.overlay.score, 1) : "Flagged" : "-"}</strong>
                <p>{selectedEntryIsRanked ? "selected score" : "selected status"}</p>
              </div>
              <div className="map-badge">
                <strong>{severityFilter === "all" ? "All" : severityFilter}</strong>
                <p>active filter</p>
              </div>
              </div>
            </details>
          </div>
          </> : null}

          <div className={`map-stage map-stage-geographic ${liveScenePulse ? "live-update-flash" : ""}${fullPageMap ? " map-stage-fullpage" : ""}`}>
            <div
              ref={mapContainerRef}
              className={`maplibre-stage${fullPageMap ? " maplibre-stage-fullpage" : ""}`}
              data-map-ready={mapReady}
              data-study-layers-ready={mapReady && safeHasLayer(mapRef.current, "heat-fill") && safeHasLayer(mapRef.current, "cooling-fill")}
            />
            {hasReleasedStudyLayers ? <aside className="map-unit-guide" aria-label="How to read the map grid">
              <strong>{mapUnitGuide.title}</strong>
              <span>{mapUnitGuide.detail}</span>
              <small>{mapUnitGuide.note}</small>
            </aside> : null}
            {mapLens === "action" ? (
              <aside className="map-action-brief" aria-label="How to use action readiness">
                <span className="eyebrow">Derived planning screen</span>
                <strong>{selectedActionEvidence ? `Selected: ${selectedActionEvidence.band.label}` : selectedEntry ? `Selected: ${selectedEntry.overlay.label}` : "Investigate warm areas first."}</strong>
                <p>{selectedActionEvidence
                  ? `Action Readiness signal ${safeToFixed(selectedActionEvidence.score, 1)} / 100 · cell ${selectedActionEvidence.cellId}. Review the evidence below, then verify ownership, use, and community priorities before proposing an action.`
                  : selectedEntry
                  ? `${selectedEntry.layerLabel} · ${selectedEntryIsRanked ? `priority ${safeToFixed(selectedEntry.overlay.score, 1)}` : "flagged evidence area"}. Review the evidence below, then verify ownership, use, and community priorities before proposing an action.`
                  : "They combine the city package’s intervention signal with its heat-and-cooling evidence. Click a cell to inspect it; verify ownership, use, and community priorities before proposing an action."}</p>
                {selectedActionEvidence || selectedEntry ? (
                  <button type="button" className="map-action-evidence-button" onClick={revealSelectedEvidence}>
                    {fullPageMap ? "View selected evidence" : "View selected evidence ↓"}
                  </button>
                ) : (
                  <small>Not a site recommendation or impact forecast.</small>
                )}
              </aside>
            ) : null}
          </div>

          {hasReleasedStudyLayers ? <div className="map-analysis-dock">
            <section className="map-legend map-selection-panel">
              <h3>{selectedActionEvidence ? "Action Readiness evidence" : thermalOnlyExperience ? "Observed thermal surface" : "Selected polygon"}</h3>
              {selectedActionEvidence ? (
                <div className="map-focus-card">
                  <div className="eyebrow">Action Readiness area</div>
                  <strong>{selectedActionEvidence.band.label}</strong>
                  <p>This cell is a model-derived investigation signal. It helps decide where to check feasibility first; it is not an approved project, site recommendation, or impact forecast.</p>
                  <div className="metric-list compact">
                    <div><span>Investigation signal</span><strong>{selectedActionEvidence.score.toFixed(1)} / 100</strong></div>
                    <div><span>Evidence cell</span><strong>{selectedActionEvidence.cellId}</strong></div>
                  </div>
                  <div className="math-explainer-card">
                    <strong>How this cell was calculated</strong>
                    <p>{selectedActionEvidence.method}. Higher values mean a stronger reason to investigate sooner, not a guaranteed benefit.</p>
                  </div>
                  <div className="map-property-list">
                    {Object.entries(selectedActionEvidence.properties)
                      .filter(([, value]) => ["string", "number", "boolean"].includes(typeof value))
                      .slice(0, 8)
                      .map(([key, value]) => (
                        <div key={key} className="map-property-row"><span>{key}</span><strong>{String(value)}</strong></div>
                      ))}
                  </div>
                </div>
              ) : selectedEntry ? (
                <div className="map-focus-card">
                  <div className="eyebrow">{selectedEntry.layerLabel}</div>
                  <strong>{selectedEntry.overlay.label}</strong>
                  <p>{overlayNarrative(selectedEntry, selectedEntryIsRanked)}</p>
                  <div className="metric-list compact">
                    <div><span>{selectedEntryIsRanked ? "Score" : "Status"}</span><strong>{selectedEntryIsRanked ? selectedEntry.overlay.score.toFixed(1) : "Flagged, not ranked"}</strong></div>
                    <div><span>{selectedEntryIsRanked ? "Class" : "Condition"}</span><strong>{selectedConditionClass}</strong></div>
                  </div>
                  {selectedEntryIsRanked ? (
                    <div className="value-bars">
                      {selectedBreakdown.map((item) => (
                        <div key={item.label} className="value-bar-row">
                          <div className="value-bar-label">
                            <span>{item.label}</span>
                            <strong>{item.value.toFixed(0)}</strong>
                          </div>
                          <div className="value-bar-track">
                            <progress className={`value-bar-meter ${item.tone}`} max={100} value={Math.max(8, Math.min(100, item.value))} />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  <div className="math-explainer-card">
                    <strong>Why this area matters</strong>
                    <p>{plainMathExplanation(selectedEntry, selectedEntryIsRanked)}</p>
                    {selectedEntry.layer === "cooling" ? (
                      <p><strong>Calculation:</strong> {coolingGapCalculation(selectedEntry.overlay.properties, selectedEntry.overlay.score)}</p>
                    ) : null}
                  </div>
                  <div className="mitigation-strip">
                    {selectedMitigations.map((item) => (
                      <Link
                        key={item}
                        to="/scenarios"
                        search={{
                          cityId: data.cityId,
                          budgetUsd: selectedScenarioBudget,
                          focus: item,
                          sourceLayer: selectedEntry.layerLabel,
                          selectedLabel: selectedEntry.overlay.label,
                          selectedTargetId: overlaySourceTargetId(selectedEntry),
                        }}
                        className="mitigation-chip"
                      >
                        {item}
                      </Link>
                    ))}
                  </div>
                  {selectedProperties.length ? (
                    <div className="map-property-list">
                      {selectedProperties.map(([key, value]) => (
                        <div key={key} className="map-property-row">
                          <span>{key}</span>
                          <strong>{String(value)}</strong>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="muted">{thermalOnlyExperience ? "Move over a colored cell to inspect its observed land-surface temperature." : "Turn on at least one layer to inspect polygons."}</p>
              )}
            </section>

            <section className="map-legend map-next-step-panel">
              <span className="eyebrow">Start here</span>
              <h3>{thermalOnlyExperience ? "Read the observation in context" : "One place to inspect first"}</h3>
              <p className="map-layer-summary">{thermalOnlyExperience ? "Colors show an observed daytime land-surface-temperature scene. They do not represent air temperature, personal exposure, or a seasonal average." : "A model-derived starting point for local investigation—not an observed temperature, prediction, or funding recommendation."}</p>
              {highestRankedEntry ? (
                <article className="map-highest-rank-callout">
                  <div>
                    <span className="eyebrow">Highest-ranked bottleneck</span>
                    <strong>{highestRankedEntry.overlay.score.toFixed(1)} · {highestRankedEntry.overlay.scoreClass} priority</strong>
                    <p>Top result in the current map filter. Viewing it does not select or highlight the cell.</p>
                  </div>
                  <button type="button" className="map-toggle" onClick={() => viewEntryOnMap(highestRankedEntry)}>View on map</button>
                </article>
              ) : null}
            </section>

            {!thermalOnlyExperience ? <>
            <details className="map-legend map-insight-disclosure">
              <summary><span>Explore the priority queue</span><small>{researchQueue.length} ranked locations</small></summary>
              <p className="map-layer-summary">Compare the derived bottlenecks only when you need a broader investigation queue.</p>
              {researchQueue.length ? researchQueue.map((entry, index) => (
                <button
                  key={entry.key}
                  type="button"
                  className={`map-insight-card ${selectedEntry?.key === entry.key ? "active" : ""}`}
                  onClick={() => setSelectedKey(entry.key)}
                >
                  <div className="map-insight-head">
                    <span className={`legend-chip map-chip-inline ${entry.layer === "heat" ? "heat" : "cooling"}`} />
                    <strong>{index + 1}. {entry.layerLabel}</strong>
                  </div>
                  <p>{overlayNarrative(entry, true)}</p>
                  <p>Class: {entry.overlay.scoreClass} | Score: {entry.overlay.score.toFixed(1)}</p>
                </button>
              )) : (
                <p className="muted">No ranked bottlenecks match the current layer and severity filters. Cooling gaps remain visible as flagged conditions, without a fabricated within-layer rank.</p>
              )}
              {!coolingScoresAreRanked && coolingVisibleCount > 0 ? (
                <p className="map-layer-summary">{coolingVisibleCount} cooling-gap zones are flagged, but the bundled values are identical. They are intentionally excluded from this ranked queue.</p>
              ) : null}
            </details>

            <details className="map-legend map-insight-disclosure">
              <summary><span>Explore cooling gaps</span><small>{coolingAccessBands.length} gap bands</small></summary>
              <p className="map-layer-summary">Higher cooling-gap score means a harder modeled route to inferred cooling sinks. Equal scores are ties in this graph-based surface, not an invented finer ordering.</p>
              {coolingAccessBands.length ? coolingAccessBands.map((band, index) => (
                <button
                  key={band.score}
                  type="button"
                  className={`map-insight-card ${selectedEntry ? band.entries.some((entry) => entry.key === selectedEntry.key) ? "active" : "" : ""}`}
                  onClick={() => setSelectedKey(band.entries[0].key)}
                >
                  <div className="map-insight-head">
                    <span className="legend-chip map-chip-inline cooling" />
                    <strong>{index === 0 ? "Largest cooling-gap band" : `Cooling-gap band ${index + 1}`}</strong>
                  </div>
                  <p>{band.entries.length} {band.entries.length === 1 ? "cell has" : "cells share"} this modeled access band. Select to inspect a representative cell on the map.</p>
                  <p>Cooling-gap score: {band.score.toFixed(1)} / 100</p>
                </button>
              )) : (
                <p className="muted">No rankable cooling-gap cells match the current layer and severity filters.</p>
              )}
            </details>

            <details className="map-legend map-insight-disclosure">
              <summary><span>See intervention highlights</span><small>{data.highlights.length} planning signals</small></summary>
              {data.highlights.map((item) => (
                <div key={item.title} className="plan-card-mini">
                  <strong>{item.title}</strong>
                  <p>{item.description}</p>
                  <p>{item.valueLabel === "zones" ? `${item.value} zones` : `Score: ${item.value.toFixed(1)}`}</p>
                </div>
              ))}
            </details>
            </> : activeThermalSource ? (
              <section className="map-legend map-next-step-panel">
                <span className="eyebrow">Released source</span>
                <h3>{activeThermalSource.sourceName}</h3>
                <div className="metric-list compact">
                  <div><span>Observed scene</span><strong>{formatLiveTimestamp(activeThermalSource.capturedAt)}</strong></div>
                  <div><span>Display cells</span><strong>{thermalCellCount.toLocaleString()}</strong></div>
                  <div><span>Mean surface temperature</span><strong>{safeToFixed(activeThermalSource.meanTempC, 1)}°C</strong></div>
                  <div><span>Observed range</span><strong>{safeToFixed(activeThermalSource.minTempC, 1)}–{safeToFixed(activeThermalSource.maxTempC, 1)}°C</strong></div>
                </div>
                <p className="map-layer-summary">The display is a bounded representative rendering of the registered raster. Source values, QA exclusions, provenance, and limitations remain attached to the release.</p>
              </section>
            ) : null}
          </div> : (
            <section className="map-boundary-only-note" aria-label="Boundary map status">
              <span className="eyebrow">Verified scope only</span>
              <strong>This map shows the registered study boundary.</strong>
              <p>Local heat, cooling-access, priority, and intervention layers stay hidden until their evidence and release gates pass.</p>
            </section>
          )}
        </div>

        {hasReleasedStudyLayers && !shellCollapsed && !fullPageMap ? (
          <details className="map-sidebar map-sidebar-desktop-drawer">
            <summary className="map-sidebar-tray-summary">
              <div className="map-sidebar-tray-copy">
                <strong>Map controls, sources, and methods</strong>
                <span>Fine-tune layers or review the evidence behind this view.</span>
              </div>
              <span className="map-sidebar-tray-pill">Open</span>
            </summary>
            {sidebarContent}
          </details>
        ) : null}
      </div>

      {hasReleasedStudyLayers && shellCollapsed && !fullPageMap ? (
        <details
          className="map-sidebar map-sidebar-collapsed-drawer"
          open={sidebarTrayOpen}
          onToggle={(event) => setSidebarTrayOpen(event.currentTarget.open)}
        >
          <summary className="map-sidebar-tray-summary">
            <div className="map-sidebar-tray-copy">
              <strong>Atlas control tray</strong>
              <span>
                {activeControlTab[0].toUpperCase() + activeControlTab.slice(1)} controls, live heat status, provenance, and verification
              </span>
            </div>
            <span className="map-sidebar-tray-pill">{sidebarTrayOpen ? "Hide" : "Show"}</span>
          </summary>
          {sidebarContent}
        </details>
      ) : null}
    </article>
  );
}
