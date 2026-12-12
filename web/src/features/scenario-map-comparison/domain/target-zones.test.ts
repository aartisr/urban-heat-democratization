import { describe, expect, it } from "vitest";
import { buildScenarioTargetZones } from "./target-zones";

describe("buildScenarioTargetZones", () => {
  it("keeps only source-backed actions with valid governed bounds", () => {
    const zones = buildScenarioTargetZones([
      { interventionId: "trees", name: "Street trees", category: "green", evidenceMode: "spectral_action_readiness", targetBounds: [-71.1, 42.3, -71, 42.4] } as never,
      { interventionId: "walls", name: "Green walls", category: "green", evidenceMode: "generic_comparative_benchmark", targetBounds: [-71.1, 42.3, -71, 42.4] } as never,
      { interventionId: "roads", name: "Cool pavement", category: "surface", evidenceMode: "spectral_action_readiness", targetBounds: null } as never,
    ]);

    expect(zones).toHaveLength(1);
    expect(zones[0]).toMatchObject({ label: "Street trees", targetId: "trees", order: 1, geometryStatus: "bounds_only" });
  });

  it("joins actions to exact action-readiness feature geometry", () => {
    const zones = buildScenarioTargetZones([
      { interventionId: "trees", name: "Street trees", category: "green", evidenceMode: "spectral_action_readiness", targetId: "cell-7", targetBounds: [-71.1, 42.3, -71, 42.4] } as never,
    ], { type: "FeatureCollection", features: [{ type: "Feature", id: "action-readiness-0", geometry: { type: "Polygon", coordinates: [[[-71.1, 42.3], [-71, 42.3], [-71, 42.4], [-71.1, 42.4], [-71.1, 42.3]]] }, properties: { cell_id: "cell-7" } }] });

    expect(zones[0]).toMatchObject({ geometryStatus: "exact_cells" });
    expect(zones[0]?.points?.[0]).toEqual({ x: -71.1, y: 42.3 });
  });

  it("joins namespaced scenario lineage to the same exact feature geometry", () => {
    const zones = buildScenarioTargetZones([
      { interventionId: "trees", name: "Street trees", category: "green", evidenceMode: "spectral_action_readiness", targetId: "boston:checksum123:cell-7", targetBounds: [-71.1, 42.3, -71, 42.4] } as never,
    ], { type: "FeatureCollection", features: [{ type: "Feature", id: "action-readiness-0", geometry: { type: "Polygon", coordinates: [[[-71.1, 42.3], [-71, 42.3], [-71, 42.4], [-71.1, 42.4], [-71.1, 42.3]]] }, properties: { cell_id: "cell-7" } }] });

    expect(zones[0]?.geometryStatus).toBe("exact_cells");
  });
});
