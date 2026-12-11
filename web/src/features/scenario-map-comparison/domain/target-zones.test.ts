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
    expect(zones[0]).toMatchObject({ label: "Street trees", targetId: "trees", order: 1 });
  });
});
