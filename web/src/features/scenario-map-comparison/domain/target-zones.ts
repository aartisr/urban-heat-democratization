import type { GeoJsonFeatureCollection, Point, ScenarioAction } from "../../../lib/types";
import { isFundableSpatialAction } from "./scenario-grid";
import { targetLineageKey } from "./target-lineage";

export type ScenarioTargetZone = {
  id: string;
  label: string;
  bounds: [number, number, number, number];
  color: string;
  order: number;
  targetId: string;
  points?: Point[];
  geometryStatus: "exact_cells" | "bounds_only";
};

const ZONE_COLORS = ["#0f766e", "#2563eb", "#9333ea", "#c2410c", "#15803d", "#be123c"] as const;

function validBounds(bounds: ScenarioAction["targetBounds"]): bounds is [number, number, number, number] {
  return Boolean(bounds && bounds.length === 4 && bounds.every(Number.isFinite)
    && bounds[0] < bounds[2] && bounds[1] < bounds[3]);
}

function outerRing(feature: GeoJsonFeatureCollection["features"][number]): Point[] {
  const geometry = feature.geometry;
  if (!geometry || !Array.isArray(geometry.coordinates)) return [];
  const coordinates = geometry.coordinates as unknown[];
  const ring = geometry.type === "Polygon"
    ? coordinates[0]
    : geometry.type === "MultiPolygon"
      ? (coordinates[0] as unknown[] | undefined)?.[0]
      : undefined;
  if (!Array.isArray(ring)) return [];
  return ring.flatMap((point) => Array.isArray(point) && point.length >= 2 && Number.isFinite(Number(point[0])) && Number.isFinite(Number(point[1]))
    ? [{ x: Number(point[0]), y: Number(point[1]) }]
    : []);
}

function featureTargetId(feature: GeoJsonFeatureCollection["features"][number]) {
  const properties = feature.properties ?? {};
  const candidate = properties.cellId ?? properties.cell_id ?? properties.targetId ?? properties.target_id ?? properties.gridId ?? feature.id;
  return candidate == null ? null : String(candidate);
}

/**
 * Converts source-backed action targets into map-safe investigation zones.
 * Actions without governed geometry remain visible in the ledger, but are
 * deliberately not placed on the map as if they were project sites.
 */
export function buildScenarioTargetZones(actions: ScenarioAction[], actionReadinessGeojson?: GeoJsonFeatureCollection | null): ScenarioTargetZone[] {
  const featureIndex = new Map((actionReadinessGeojson?.features ?? []).flatMap((feature) => {
    const id = featureTargetId(feature);
    const points = outerRing(feature);
    const key = targetLineageKey(id);
    return key && points.length >= 3 ? [[key, points] as const] : [];
  }));
  return actions.flatMap((action, index) => {
    if (!isFundableSpatialAction(action) || action.evidenceMode !== "spectral_action_readiness" || !validBounds(action.targetBounds)) return [];
    const targetId = action.targetId ?? action.interventionId;
    const points = featureIndex.get(targetLineageKey(targetId) ?? targetId);
    return [{
      id: `${action.interventionId}:${targetId}`,
      label: action.name,
      bounds: action.targetBounds,
      color: ZONE_COLORS[index % ZONE_COLORS.length],
      order: index + 1,
      targetId,
      points,
      geometryStatus: points ? "exact_cells" : "bounds_only",
    }];
  });
}
