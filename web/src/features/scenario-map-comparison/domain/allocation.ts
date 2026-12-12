import type { ScenarioAction, ScenarioRecord } from "../../../lib/types";

export type AllocationEvidenceState = "costed_quantity" | "below_unit_threshold" | "ranked_envelope" | "benchmark_envelope" | "unallocated";

export type AllocationLedgerLine = {
  id: string;
  label: string;
  state: AllocationEvidenceState;
  allocatedUsd: number;
  committedUsd: number;
  residualUsd: number;
  quantity: number | null;
  measurementUnit: string | null;
  evidenceLabel: string;
  explanation: string;
  calculation: string;
  influence: string;
};

export type AllocationLedger = {
  budgetUsd: number;
  committedUsd: number;
  provisionalUsd: number;
  unallocatedUsd: number;
  reconciliationUsd: number;
  lines: AllocationLedgerLine[];
};

export type AllocationLedgerExport = {
  schemaVersion: 1;
  kind: "urban-heat-allocation-ledger";
  exportedAt: string;
  scenario: {
    id: string;
    cityId: string;
    label: string;
    planningMode: ScenarioRecord["planningMode"];
    budgetUsd: number;
  };
  allocationSummary: ScenarioRecord["allocationSummary"];
  evidenceSummary: ScenarioRecord["evidenceSummary"];
  ledger: AllocationLedger;
  limitations: string[];
};

const nonNegative = (value: number | null | undefined) => Math.max(0, value ?? 0);

function lineForAction(action: ScenarioAction): AllocationLedgerLine {
  const allocatedUsd = nonNegative(action.allocatedBudgetUsd);
  if ((action.costStatus === "verified_unit_cost" || action.costStatus === "seed_public_estimate") && action.unitCostUsd != null && action.unitCostUsd > 0) {
    const availableQuantity = action.targetQuantity == null ? Number.POSITIVE_INFINITY : Math.max(0, Math.floor(action.targetQuantity));
    const quantity = Math.min(Math.floor(allocatedUsd / action.unitCostUsd), availableQuantity);
    const committedUsd = quantity * action.unitCostUsd;
    if (quantity === 0) {
      return {
        id: action.interventionId,
        label: action.name,
        state: "below_unit_threshold",
        allocatedUsd,
        committedUsd: 0,
        residualUsd: allocatedUsd,
        quantity: null,
        measurementUnit: action.measurementUnit ?? null,
        evidenceLabel: "Deferred — below one unit",
        explanation: "This action is eligible, but the allocated envelope cannot fund one complete unit. It is not shown as a funded quantity or mapped intervention.",
        calculation: `${allocatedUsd.toLocaleString()} ÷ ${action.unitCostUsd.toLocaleString()} unit cost = less than one whole ${action.measurementUnit ?? "unit"}. The full amount remains unallocated until this action can be funded or reprioritized.`,
        influence: action.decisionInfluence?.summary ?? "The action remains ranked by evidence, but its current budget share is insufficient for a complete unit.",
      };
    }
    return {
      id: action.interventionId,
      label: action.name,
      state: "costed_quantity",
      allocatedUsd,
      committedUsd,
      residualUsd: allocatedUsd - committedUsd,
      quantity,
      measurementUnit: action.measurementUnit ?? null,
      evidenceLabel: "Verified unit cost",
      explanation: "A whole quantity is shown only because this action has a stated unit cost. Any amount below one unit remains unallocated.",
      calculation: `${allocatedUsd.toLocaleString()} ÷ ${action.unitCostUsd.toLocaleString()} unit cost = ${quantity.toLocaleString()} whole ${action.measurementUnit ?? "unit"}${action.targetQuantity == null ? "" : `, capped at ${action.targetQuantity.toLocaleString()}`}. ${residualUsd(allocatedUsd, committedUsd)} remains unallocated.`,
      influence: action.decisionInfluence?.summary ?? "This saved record does not include per-action influence lineage; the quantity is driven by the stated unit cost and budget envelope.",
    };
  }

  const benchmark = action.costStatus === "benchmark_only";
  return {
    id: action.interventionId,
    label: action.name,
    state: benchmark ? "benchmark_envelope" : "ranked_envelope",
    allocatedUsd,
    committedUsd: 0,
    residualUsd: 0,
    quantity: null,
    measurementUnit: action.measurementUnit ?? null,
    evidenceLabel: benchmark ? "Benchmark-only" : "Ranking-only",
    explanation: benchmark
      ? "This is a benchmark planning envelope, not a source-supported installation quantity."
      : "This is a comparative planning envelope, not a source-supported installation quantity.",
    calculation: `${allocatedUsd.toLocaleString()} is an envelope only; no unit cost is available, so no installation quantity is calculated.`,
    influence: action.decisionInfluence?.summary ?? (action.evidenceMode === "evidence_unavailable" ? "Spatial evidence was unavailable or withheld; this row remains generic." : "This row is driven by comparative priority and the selected budget, not a city-specific spectral signal."),
  };
}

/**
 * A map marker represents a funded whole unit, not merely a ranked action or
 * a partial budget envelope. This keeps the ledger and every map surface
 * honest about what the selected scenario actually funds.
 */
export function isFundedScenarioAction(action: ScenarioAction): boolean {
  // Legacy previews may omit allocation fields entirely. Preserve their
  // governed spatial behavior; only an explicit budget envelope can prove
  // that an action is below its whole-unit threshold.
  if (action.allocatedBudgetUsd == null) return true;
  if (action.allocatedBudgetUsd <= 0) return false;
  if (action.unitCostUsd == null || action.unitCostUsd <= 0) return true;
  const line = lineForAction(action);
  return line.state === "costed_quantity" && (line.quantity ?? 0) > 0;
}

function residualUsd(allocatedUsd: number, committedUsd: number) {
  const residual = Math.max(0, allocatedUsd - committedUsd);
  return residual > 0 ? `$${residual.toLocaleString()}` : "Nothing";
}

/**
 * Converts an existing scenario record into an auditable display ledger.
 * It never creates quantities for actions without a verified unit-cost input.
 */
export function buildAllocationLedger(scenario: ScenarioRecord): AllocationLedger {
  const lines = scenario.recommendedActions.map(lineForAction);
  const committedUsd = lines.reduce((sum, line) => sum + line.committedUsd, 0);
  const provisionalUsd = lines.filter((line) => line.state !== "costed_quantity").reduce((sum, line) => sum + line.allocatedUsd, 0);
  const wholeUnitResidualUsd = lines.reduce((sum, line) => sum + line.residualUsd, 0);
  const actionAllocationUsd = lines.reduce((sum, line) => sum + line.allocatedUsd, 0);
  const summaryUnallocatedUsd = nonNegative(scenario.allocationSummary.unallocatedBudgetUsd);
  const reconciliationUsd = Math.max(0, scenario.budgetUsd - actionAllocationUsd - summaryUnallocatedUsd);
  const unallocatedUsd = summaryUnallocatedUsd + wholeUnitResidualUsd + reconciliationUsd;
  return { budgetUsd: scenario.budgetUsd, committedUsd, provisionalUsd, unallocatedUsd, reconciliationUsd, lines };
}

/** A portable audit record; it preserves uncertainty rather than filling gaps. */
export function createAllocationLedgerExport(scenario: ScenarioRecord, exportedAt = new Date().toISOString()): AllocationLedgerExport {
  return {
    schemaVersion: 1,
    kind: "urban-heat-allocation-ledger",
    exportedAt,
    scenario: {
      id: scenario.id,
      cityId: scenario.cityId,
      label: scenario.label,
      planningMode: scenario.planningMode,
      budgetUsd: scenario.budgetUsd,
    },
    allocationSummary: scenario.allocationSummary,
    evidenceSummary: scenario.evidenceSummary,
    ledger: buildAllocationLedger(scenario),
    limitations: [
      "This is a planning allocation record, not a procurement authorization, completed-project register, or temperature forecast.",
      "Only verified unit-cost actions receive a stated quantity; ranked and benchmark envelopes retain their uncertainty.",
      "No project location is implied unless a separately governed candidate or verified geometry record exists.",
    ],
  };
}
