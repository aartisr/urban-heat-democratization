"""Versioned contract for scenario audit exports."""

from __future__ import annotations

SCENARIO_AUDIT_SCHEMA_VERSION = 1
SCENARIO_AUDIT_CONTRACT_VERSION = "scenario-audit/1"
REQUIRED_LINEAGE_FIELDS = frozenset({
    "interventionId",
    "evidenceMode",
    "decisionInfluence",
    "limitations",
})


def validate_scenario_audit_export(payload: object) -> dict[str, object]:
    """Validate the compact audit envelope without validating arbitrary scenario fields."""
    errors: list[str] = []
    if not isinstance(payload, dict):
        return {"valid": False, "errors": ["Audit export must be an object."], "schemaVersion": None}
    if payload.get("schemaVersion") != SCENARIO_AUDIT_SCHEMA_VERSION:
        errors.append(f"Audit export schemaVersion must be {SCENARIO_AUDIT_SCHEMA_VERSION}.")
    if payload.get("exportType") != "scenario-audit":
        errors.append("Audit export must declare exportType=scenario-audit.")
    if payload.get("contractVersion") != SCENARIO_AUDIT_CONTRACT_VERSION:
        errors.append(f"Audit export contractVersion must be {SCENARIO_AUDIT_CONTRACT_VERSION}.")
    for key in ("exportedAt", "scenarioId", "cityId", "planningMode", "scenarioEvidence", "evidenceSummary", "decisionInfluence", "scenario"):
        if key not in payload:
            errors.append(f"Audit export is missing {key}.")
    lineage = payload.get("decisionInfluence")
    if not isinstance(lineage, list):
        errors.append("Audit export decisionInfluence must be a list.")
    else:
        for index, item in enumerate(lineage):
            if not isinstance(item, dict):
                errors.append(f"Decision lineage item {index} must be an object.")
                continue
            missing = sorted(REQUIRED_LINEAGE_FIELDS - set(item))
            errors.extend(f"Decision lineage item {index} is missing {field}." for field in missing)
            if not isinstance(item.get("limitations"), list):
                errors.append(f"Decision lineage item {index} limitations must be a list.")
    return {"valid": not errors, "errors": errors, "schemaVersion": payload.get("schemaVersion")}
