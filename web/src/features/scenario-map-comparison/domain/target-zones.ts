import type { ScenarioAction } from "../../../lib/types";

export type ScenarioTargetZone = {
  id: string;
  label: string;
  bounds: [number, number, number, number];
  color: string;
  order: number;
  targetId: string;
};

const ZONE_COLORS = ["#0f766e", "#2563eb", "#9333ea", "#c2410c", "#15803d", "#be123c"] as const;

function validBounds(bounds: ScenarioAction["targetBounds"]): bounds is [number, number, number, number] {
  return Boolean(bounds && bounds.length === 4 && bounds.every(Number.isFinite)
    && bounds[0] < bounds[2] && bounds[1] < bounds[3]);
}

/**
 * Converts source-backed action targets into map-safe investigation zones.
 * Actions without governed geometry remain visible in the ledger, but are
 * deliberately not placed on the map as if they were project sites.
 */
export function buildScenarioTargetZones(actions: ScenarioAction[]): ScenarioTargetZone[] {
  return actions.flatMap((action, index) => {
    if (action.evidenceMode !== "spectral_action_readiness" || !validBounds(action.targetBounds)) return [];
    const targetId = action.targetId ?? action.interventionId;
    return [{
      id: `${action.interventionId}:${targetId}`,
      label: action.name,
      bounds: action.targetBounds,
      color: ZONE_COLORS[index % ZONE_COLORS.length],
      order: index + 1,
      targetId,
    }];
  });
}
