import type { GeoJsonFeature, GeoJsonFeatureCollection, ScenarioRecord } from "../../../lib/types";
import { isFundedScenarioAction } from "./allocation";
import { targetIdsMatch } from "./target-lineage";

export type ScenarioGridMatchMethod = "target_id" | "target_bounds_overlap" | "target_bounds_declared";

export type ScenarioGridUnmatchedAction = {
  interventionId: string;
  name: string;
  targetId: string | null;
  reason: "missing_spatial_lineage" | "no_matching_feature" | "invalid_target_bounds" | "no_allocated_budget" | "below_unit_threshold";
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

/** Stable catalog preview used when an atlas has no selected scenario record. */
export const ATLAS_DEFAULT_SCENARIO_SELECTION = {
  budgetUsd: 120000,
  planningMode: "benchmark_share" as const,
};

/** Count only actions that carry enough lineage to be placed on a map. */
export function scenarioSpatialActionCount(scenario: ScenarioRecord): number {
  return scenario.recommendedActions.filter((action) => (
    action.evidenceMode === "spectral_action_readiness"
    && action.targetId != null
    && validBounds(action.targetBounds)
    && isFundableSpatialAction(action)
  )).length;
}

export type ScenarioActionMarkerProperties = {
  scenarioColor: string;
  scenarioId: string;
  scenarioName: string;
  scenarioBudgetUsd: number;
  scenarioPlanningMode: string;
  scenarioLabel: string;
  scenarioOrder: number;
  scenarioTargetId: string;
  scenarioMatchMethod: ScenarioGridMatchMethod;
  scenarioGeometryStatus: "exact_cells" | "bounds_only";
  scenarioCellCount: number;
  scenarioMarkerLabel: string;
  scenarioIconGlyph: string;
};

const SCENARIO_COLORS = ["#0f766e", "#2563eb", "#9333ea", "#c2410c", "#15803d", "#be123c"] as const;
const MAX_FEATURES_PER_ACTION = 250;

function scenarioIconGlyph(label: string) {
  const text = label.toLowerCase();
  if (text.includes("tree") || text.includes("canopy") || text.includes("plant")) return "♣";
  if (text.includes("shade") || text.includes("shelter")) return "☂";
  if (text.includes("roof")) return "⌂";
  if (text.includes("permeable")) return "≋";
  if (text.includes("pavement") || text.includes("paving") || text.includes("surface")) return "▱";
  if (text.includes("cooling") || text.includes("access") || text.includes("node") || text.includes("center")) return "✚";
  return "✦";
}

function scenarioContext(scenario: ScenarioRecord | null) {
  return {
    scenarioId: scenario?.id ?? "atlas-spatial-preview",
    scenarioName: scenario?.label ?? "Atlas spatial preview",
    scenarioBudgetUsd: scenario?.budgetUsd ?? 0,
    scenarioPlanningMode: scenario?.planningMode ?? "unknown",
  };
}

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

/**
 * A spatial marker represents a funded, mappable intervention—not merely a
 * ranked row in the what-if response. Keep this predicate shared by every
 * map surface so zero-budget and below-unit rows cannot reappear as icons.
 */
export function isFundableSpatialAction(action: ScenarioRecord["recommendedActions"][number]) {
  return isFundedScenarioAction(action);
}

function overlaps(feature: Bounds, target: [number, number, number, number]) {
  const width = Math.min(feature.maxLng, target[2]) - Math.max(feature.minLng, target[0]);
  const height = Math.min(feature.maxLat, target[3]) - Math.max(feature.minLat, target[1]);
  // Edge-touching cells are not covered by the target. Treating them as
  // matches was the source of the atlas drift when a namespaced target ID did
  // not match the underlying source cell ID.
  return width > 0 && height > 0;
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
  const context = scenarioContext(scenario);
  const unmatchedActions: ScenarioGridUnmatchedAction[] = [];
  const selectedFeatures: GeoJsonFeature[] = [];

  actions.forEach((action, actionIndex) => {
    const targetId = action.targetId == null ? null : String(action.targetId);
    const targetBounds = action.targetBounds;
    if (!isFundableSpatialAction(action)) {
      const unitCost = action.unitCostUsd ?? 0;
      const hasUnitCost = unitCost > 0;
      unmatchedActions.push({
        interventionId: action.interventionId,
        name: action.name,
        targetId,
        reason: action.allocatedBudgetUsd == null || action.allocatedBudgetUsd <= 0
          ? "no_allocated_budget"
          : hasUnitCost && action.allocatedBudgetUsd < unitCost
            ? "below_unit_threshold"
            : "no_allocated_budget",
      });
      return;
    }
    if (action.evidenceMode !== "spectral_action_readiness" || targetId == null || !validBounds(targetBounds)) {
      unmatchedActions.push({ interventionId: action.interventionId, name: action.name, targetId, reason: targetId == null || !targetBounds ? "missing_spatial_lineage" : "invalid_target_bounds" });
      return;
    }

    const exactMatches = validSourceFeatures.filter((feature) => targetIdsMatch(featureTargetId(feature), targetId));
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
          ...context,
          scenarioColor: SCENARIO_COLORS[actionIndex % SCENARIO_COLORS.length],
          scenarioLabel: action.name,
          scenarioOrder: actionIndex + 1,
          scenarioTargetId: targetId,
          scenarioMatchMethod: matchMethod,
          scenarioIconGlyph: scenarioIconGlyph(action.name),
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

/**
 * Produces one deterministic action marker per matched action. The marker is
 * the center of the matched evidence-cell envelope, not a guessed parcel or
 * project site. Polygon cells remain the authoritative spatial layer.
 */
export function buildScenarioActionMarkers(source: GeoJsonFeatureCollection, scenario: ScenarioRecord | null = null): GeoJsonFeatureCollection {
  const context = scenarioContext(scenario);
  const groups = new Map<string, { minLng: number; minLat: number; maxLng: number; maxLat: number; properties: ScenarioActionMarkerProperties }>();
  source.features.forEach((feature) => {
    const properties = feature.properties ?? {};
    const order = Number(properties.scenarioOrder);
    const targetId = properties.scenarioTargetId == null ? null : String(properties.scenarioTargetId);
    const bounds = featureBounds(feature);
    if (!Number.isFinite(order) || order < 1 || targetId === null || bounds === null) return;
    const key = `${order}:${targetId}`;
    const existing = groups.get(key);
    if (existing) {
      existing.minLng = Math.min(existing.minLng, bounds.minLng);
      existing.minLat = Math.min(existing.minLat, bounds.minLat);
      existing.maxLng = Math.max(existing.maxLng, bounds.maxLng);
      existing.maxLat = Math.max(existing.maxLat, bounds.maxLat);
      existing.properties.scenarioCellCount += 1;
      return;
    }
    groups.set(key, {
      ...bounds,
      properties: {
        ...context,
        scenarioColor: String(properties.scenarioColor ?? "#0f766e"),
        scenarioLabel: String(properties.scenarioLabel ?? "Scenario action"),
        scenarioOrder: order,
        scenarioTargetId: targetId,
        scenarioMatchMethod: properties.scenarioMatchMethod === "target_bounds_overlap" ? "target_bounds_overlap" : "target_id",
        scenarioGeometryStatus: "exact_cells",
        scenarioCellCount: 1,
        scenarioMarkerLabel: String(order),
        scenarioIconGlyph: scenarioIconGlyph(String(properties.scenarioLabel ?? "")),
      },
    });
  });
  const actions = scenario?.recommendedActions ?? [];
  actions.forEach((action, actionIndex) => {
    if (!isFundableSpatialAction(action)) return;
    if (action.evidenceMode !== "spectral_action_readiness" || !validBounds(action.targetBounds) || action.targetId == null) return;
    const targetId = String(action.targetId);
    const key = `${actionIndex + 1}:${targetId}`;
    if (groups.has(key)) return;
    groups.set(key, {
      minLng: action.targetBounds[0],
      minLat: action.targetBounds[1],
      maxLng: action.targetBounds[2],
      maxLat: action.targetBounds[3],
      properties: {
        ...context,
        scenarioColor: SCENARIO_COLORS[actionIndex % SCENARIO_COLORS.length],
        scenarioLabel: action.name,
        scenarioOrder: actionIndex + 1,
        scenarioTargetId: targetId,
        scenarioMatchMethod: "target_bounds_declared",
        scenarioGeometryStatus: "bounds_only",
        scenarioCellCount: 0,
        scenarioMarkerLabel: String(actionIndex + 1),
        scenarioIconGlyph: scenarioIconGlyph(action.name),
      },
    });
  });
  return {
    type: "FeatureCollection",
    features: [...groups.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([key, group]) => ({
      type: "Feature",
      id: `scenario-action-${key.replace(/[^A-Za-z0-9_-]/g, "-")}`,
      geometry: {
        type: "Point",
        coordinates: [0.5 * (group.minLng + group.maxLng), 0.5 * (group.minLat + group.maxLat)],
      },
      properties: group.properties,
    })),
  };
}
