import type { GeoJsonFeature, GeoJsonFeatureCollection, ScenarioRecord } from "../../../lib/types";

export type ScenarioGridMatchMethod = "target_id" | "target_bounds_overlap";

export type ScenarioGridUnmatchedAction = {
  interventionId: string;
  name: string;
  targetId: string | null;
  reason: "missing_spatial_lineage" | "no_matching_feature" | "invalid_target_bounds";
};

export type ScenarioGridDiagnostics = {
  sourceFeatureCount: number;
  invalidSourceFeatureCount: number;
  duplicateTargetIds: string[];
  matchedFeatureCount: number;
  matchedActionCount: number;
  unmatchedActions: ScenarioGridUnmatchedAction[];
};

export type ScenarioGridBuildResult = {
  geojson: GeoJsonFeatureCollection;
  diagnostics: ScenarioGridDiagnostics;
};

const SCENARIO_COLORS = ["#0f766e", "#2563eb", "#9333ea", "#c2410c", "#15803d", "#be123c"] as const;
const MAX_FEATURES_PER_ACTION = 250;

type Bounds = { minLng: number; minLat: number; maxLng: number; maxLat: number };

function featureBounds(feature: GeoJsonFeature): Bounds | null {
  const coordinates: number[][] = [];
  const visit = (value: unknown) => {
    if (!Array.isArray(value)) return;
    if (value.length >= 2 && typeof value[0] === "number" && typeof value[1] === "number") {
      coordinates.push([value[0], value[1]]);
      return;
    }
    value.forEach(visit);
  };
  visit(feature.geometry?.coordinates);
  if (!coordinates.length) return null;
  return {
    minLng: Math.min(...coordinates.map(([lng]) => lng)),
    minLat: Math.min(...coordinates.map(([, lat]) => lat)),
    maxLng: Math.max(...coordinates.map(([lng]) => lng)),
    maxLat: Math.max(...coordinates.map(([, lat]) => lat)),
  };
}

function featureTargetId(feature: GeoJsonFeature): string | null {
  const properties = feature.properties ?? {};
  const candidate = properties.cellId ?? properties.cell_id ?? properties.targetId ?? properties.target_id ?? properties.gridId ?? feature.id;
  return candidate == null ? null : String(candidate);
}

function hasRenderableGeometry(feature: GeoJsonFeature): boolean {
  const geometryType = feature.geometry?.type;
  return (geometryType === "Polygon" || geometryType === "MultiPolygon") && featureBounds(feature) !== null;
}

function validBounds(value: unknown): value is [number, number, number, number] {
  return Array.isArray(value) && value.length === 4 && value.every((item) => typeof item === "number" && Number.isFinite(item))
    && value[0] < value[2] && value[1] < value[3];
}

function overlaps(feature: Bounds, target: [number, number, number, number]) {
  return feature.minLng <= target[2] && feature.maxLng >= target[0]
    && feature.minLat <= target[3] && feature.maxLat >= target[1];
}

/**
 * Builds the city-scoped scenario grid without inventing geometry.
 * Exact source IDs win; target-bound overlap is only a fallback for packages
 * whose source feature IDs were regenerated during artifact normalization.
 */
export function buildScenarioInterventionGrid(
  scenario: ScenarioRecord | null,
  source: GeoJsonFeatureCollection | null | undefined,
): ScenarioGridBuildResult {
  const sourceFeatures = source?.features ?? [];
  const validSourceFeatures = sourceFeatures.filter(hasRenderableGeometry);
  const targetIdCounts = new Map<string, number>();
  validSourceFeatures.forEach((feature) => {
    const targetId = featureTargetId(feature);
    if (targetId !== null) targetIdCounts.set(targetId, (targetIdCounts.get(targetId) ?? 0) + 1);
  });
  const duplicateTargetIds = [...targetIdCounts.entries()]
    .filter(([, count]) => count > 1)
    .map(([targetId]) => targetId)
    .sort();
  const actions = scenario?.recommendedActions ?? [];
  const unmatchedActions: ScenarioGridUnmatchedAction[] = [];
  const selectedFeatures: GeoJsonFeature[] = [];

  actions.forEach((action, actionIndex) => {
    const targetId = action.targetId == null ? null : String(action.targetId);
    const targetBounds = action.targetBounds;
    if (action.evidenceMode !== "spectral_action_readiness" || targetId == null || !validBounds(targetBounds)) {
      unmatchedActions.push({ interventionId: action.interventionId, name: action.name, targetId, reason: targetId == null || !targetBounds ? "missing_spatial_lineage" : "invalid_target_bounds" });
      return;
    }

    const exactMatches = validSourceFeatures.filter((feature) => featureTargetId(feature) === targetId);
    const fallbackMatches = exactMatches.length ? [] : validSourceFeatures.filter((feature) => {
      const bounds = featureBounds(feature);
      return Boolean(feature.geometry && bounds && overlaps(bounds, targetBounds));
    }).slice(0, MAX_FEATURES_PER_ACTION);
    const matches = exactMatches.length ? exactMatches : fallbackMatches;
    if (!matches.length) {
      unmatchedActions.push({ interventionId: action.interventionId, name: action.name, targetId, reason: "no_matching_feature" });
      return;
    }
    const matchMethod: ScenarioGridMatchMethod = exactMatches.length ? "target_id" : "target_bounds_overlap";
    matches.forEach((feature) => {
      const properties = feature.properties ?? {};
      selectedFeatures.push({
        ...feature,
        properties: {
          ...properties,
          scenarioColor: SCENARIO_COLORS[actionIndex % SCENARIO_COLORS.length],
          scenarioLabel: action.name,
          scenarioOrder: actionIndex + 1,
          scenarioTargetId: targetId,
          scenarioMatchMethod: matchMethod,
        },
      });
    });
  });

  return {
    geojson: { type: "FeatureCollection", features: selectedFeatures },
    diagnostics: {
      sourceFeatureCount: sourceFeatures.length,
      invalidSourceFeatureCount: sourceFeatures.length - validSourceFeatures.length,
      duplicateTargetIds,
      matchedFeatureCount: selectedFeatures.length,
      matchedActionCount: actions.length - unmatchedActions.length,
      unmatchedActions,
    },
  };
}
