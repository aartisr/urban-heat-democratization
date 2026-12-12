import { describe, expect, it } from "vitest";
import type { GeoJsonFeatureCollection, ScenarioRecord } from "../../../lib/types";
import { ATLAS_DEFAULT_SCENARIO_SELECTION, buildScenarioActionMarkers, buildScenarioInterventionGrid, scenarioSpatialActionCount } from "./scenario-grid";

const scenario = (action: Record<string, unknown>): ScenarioRecord => ({
  id: "scenario-test",
  label: "Test scenario",
  cityId: "boston",
  planningMode: "best_under_budget",
  budgetUsd: 100000,
  estimatedCostUsd: 100000,
  heatReductionC: null,
  equityScore: null,
  confidence: null,
  summary: "Test",
  recommendedActions: [action as never],
  allocationSummary: { totalAllocatedBudgetUsd: 100000, unallocatedBudgetUsd: 0, allocationCoveragePct: 1, allocationMethod: "test" },
  evidenceSummary: { verifiedUnitCostCount: 0, rankingOnlyCount: 0, benchmarkOnlyCount: 0, readinessLabel: "Test", explanation: "Test" },
  benchmarkSummary: {} as never,
  exhaustiveEstimateSummary: {} as never,
});

const feature = (id: string, coordinates: number[][]): GeoJsonFeatureCollection => ({
  type: "FeatureCollection",
  features: [{ type: "Feature", id, geometry: { type: "Polygon", coordinates: [coordinates] }, properties: { cell_id: id } }],
});

describe("buildScenarioInterventionGrid", () => {
  it("defines one shared atlas catalog selection", () => {
    expect(ATLAS_DEFAULT_SCENARIO_SELECTION).toEqual({ budgetUsd: 120000, planningMode: "benchmark_share" });
  });
  it("counts only spatially eligible actions for canonical atlas selection", () => {
    const record = {
      ...scenario({ interventionId: "generic", name: "Generic benchmark", evidenceMode: "generic_comparative_benchmark", targetId: null, targetBounds: null }),
      recommendedActions: [
        { interventionId: "generic", name: "Generic benchmark", evidenceMode: "generic_comparative_benchmark", targetId: null, targetBounds: null },
        { interventionId: "trees", name: "Street trees", evidenceMode: "spectral_action_readiness", targetId: "cell-1", targetBounds: [-71.1, 42.3, -71, 42.4] },
      ] as never,
    } as ScenarioRecord;
    expect(scenarioSpatialActionCount(record)).toBe(1);
  });
  it("matches exact source target IDs", () => {
    const result = buildScenarioInterventionGrid(scenario({ interventionId: "trees", name: "Street trees", evidenceMode: "spectral_action_readiness", targetId: "cell-1", targetBounds: [-71.1, 42.3, -71, 42.4] }), feature("cell-1", [[-71.1, 42.3], [-71, 42.3], [-71, 42.4], [-71.1, 42.4], [-71.1, 42.3]]));
    expect(result.geojson.features).toHaveLength(1);
    expect(result.geojson.features[0]?.properties?.scenarioMatchMethod).toBe("target_id");
    expect(result.diagnostics.unmatchedActions).toHaveLength(0);
  });

  it("matches reproducibility-namespaced scenario IDs to their source cells", () => {
    const result = buildScenarioInterventionGrid(
      scenario({ interventionId: "trees", name: "Street trees", evidenceMode: "spectral_action_readiness", targetId: "boston:checksum123:cell-1", targetBounds: [-71.1, 42.3, -71, 42.4] }),
      feature("cell-1", [[-71.1, 42.3], [-71, 42.3], [-71, 42.4], [-71.1, 42.4], [-71.1, 42.3]]),
    );
    expect(result.geojson.features).toHaveLength(1);
    expect(result.geojson.features[0]?.properties?.scenarioMatchMethod).toBe("target_id");
  });

  it("falls back to same-city target-bound overlap when IDs were regenerated", () => {
    const result = buildScenarioInterventionGrid(scenario({ interventionId: "trees", name: "Street trees", evidenceMode: "spectral_action_readiness", targetId: "source-cell-1", targetBounds: [-71.1, 42.3, -71, 42.4] }), feature("action-readiness-0", [[-71.1, 42.3], [-71, 42.3], [-71, 42.4], [-71.1, 42.4], [-71.1, 42.3]]));
    expect(result.geojson.features).toHaveLength(1);
    expect(result.geojson.features[0]?.properties?.scenarioMatchMethod).toBe("target_bounds_overlap");
  });

  it("does not invent geometry for generic, missing, or invalid actions", () => {
    const source = feature("cell-1", [[-71.1, 42.3], [-71, 42.3], [-71, 42.4], [-71.1, 42.4], [-71.1, 42.3]]);
    const result = buildScenarioInterventionGrid(scenario({ interventionId: "walls", name: "Green walls", evidenceMode: "generic_comparative_benchmark", targetId: null, targetBounds: null }), source);
    expect(result.geojson.features).toHaveLength(0);
    expect(result.diagnostics.unmatchedActions[0]?.reason).toBe("missing_spatial_lineage");
  });

  it("does not match a non-overlapping feature", () => {
    const result = buildScenarioInterventionGrid(scenario({ interventionId: "trees", name: "Street trees", evidenceMode: "spectral_action_readiness", targetId: "missing", targetBounds: [-71.1, 42.3, -71, 42.4] }), feature("other", [[-72.1, 43.3], [-72, 43.3], [-72, 43.4], [-72.1, 43.4], [-72.1, 43.3]]));
    expect(result.geojson.features).toHaveLength(0);
    expect(result.diagnostics.unmatchedActions[0]?.reason).toBe("no_matching_feature");
  });

  it("filters invalid geometry and reports duplicate source IDs", () => {
    const valid = feature("cell-1", [[-71.1, 42.3], [-71, 42.3], [-71, 42.4], [-71.1, 42.4], [-71.1, 42.3]]).features[0];
    const source: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: [
        valid,
        { ...valid, geometry: { type: "Point", coordinates: [-71.05, 42.35] } },
        { ...valid, id: "cell-1-copy" },
      ],
    };
    const result = buildScenarioInterventionGrid(scenario({ interventionId: "trees", name: "Street trees", evidenceMode: "spectral_action_readiness", targetId: "cell-1", targetBounds: [-71.1, 42.3, -71, 42.4] }), source);
    expect(result.geojson.features).toHaveLength(2);
    expect(result.diagnostics.invalidSourceFeatureCount).toBe(1);
    expect(result.diagnostics.duplicateTargetIds).toEqual(["cell-1"]);
  });

  it("places one numbered marker at the matched action envelope center", () => {
    const result = buildScenarioInterventionGrid(scenario({ interventionId: "trees", name: "Street trees", evidenceMode: "spectral_action_readiness", targetId: "cell-1", targetBounds: [-71.1, 42.3, -71, 42.4] }), feature("cell-1", [[-71.1, 42.3], [-71, 42.3], [-71, 42.4], [-71.1, 42.4], [-71.1, 42.3]]));
    const markers = buildScenarioActionMarkers(result.geojson, scenario({ interventionId: "trees", name: "Street trees", evidenceMode: "spectral_action_readiness", targetId: "cell-1", targetBounds: [-71.1, 42.3, -71, 42.4] }));
    expect(markers.features).toHaveLength(1);
    const coordinates = markers.features[0]?.geometry?.coordinates as number[];
    expect(coordinates[0]).toBeCloseTo(-71.05, 10);
    expect(coordinates[1]).toBeCloseTo(42.35, 10);
    expect(markers.features[0]?.properties?.scenarioMarkerLabel).toBe("1");
    expect(markers.features[0]?.properties?.scenarioCellCount).toBe(1);
    expect(markers.features[0]?.properties?.scenarioName).toBe("Test scenario");
    expect(markers.features[0]?.properties?.scenarioPlanningMode).toBe("best_under_budget");
  });

  it("keeps a spatially eligible action visible as a bounds-only marker when cells are not in the bounded atlas payload", () => {
    const actionScenario = scenario({ interventionId: "roofs", name: "Cool roofs", evidenceMode: "spectral_action_readiness", targetId: "missing-cell", targetBounds: [-71.2, 42.2, -71.1, 42.3] });
    const grid = buildScenarioInterventionGrid(actionScenario, { type: "FeatureCollection", features: [] });
    const markers = buildScenarioActionMarkers(grid.geojson, actionScenario);
    expect(markers.features).toHaveLength(1);
    expect(markers.features[0]?.properties?.scenarioGeometryStatus).toBe("bounds_only");
    expect(markers.features[0]?.properties?.scenarioCellCount).toBe(0);
    expect(markers.features[0]?.properties?.scenarioMatchMethod).toBe("target_bounds_declared");
  });

  it("uses the same funded-unit rule for grids and atlas markers", () => {
    const actionScenario = scenario({
      interventionId: "shade",
      name: "Shade structures",
      evidenceMode: "spectral_action_readiness",
      targetId: "shade-cell",
      targetBounds: [-71.2, 42.2, -71.1, 42.3],
      allocatedBudgetUsd: 500,
      unitCostUsd: 1000,
      costStatus: "verified_unit_cost",
      measurementUnit: "structure",
    });
    const grid = buildScenarioInterventionGrid(actionScenario, { type: "FeatureCollection", features: [] });
    const markers = buildScenarioActionMarkers(grid.geojson, actionScenario);
    expect(grid.geojson.features).toHaveLength(0);
    expect(markers.features).toHaveLength(0);
    expect(grid.diagnostics.unmatchedActions[0]?.reason).toBe("below_unit_threshold");
  });
});
