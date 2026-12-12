import json
from pathlib import Path

from core.scenario_audit_contract import SCENARIO_AUDIT_CONTRACT_VERSION, validate_scenario_audit_export


def test_invalid_audit_fixtures_are_rejected():
    path = Path(__file__).parent / "fixtures" / "scenario_audit_invalid_payloads.json"
    fixtures = json.loads(path.read_text(encoding="utf-8"))

    for fixture in fixtures:
        result = validate_scenario_audit_export(fixture["payload"])
        assert result["valid"] is False, fixture["name"]
        assert result["errors"], fixture["name"]


def test_valid_audit_requires_explicit_contract_version():
    payload = {
        "schemaVersion": 1,
        "contractVersion": SCENARIO_AUDIT_CONTRACT_VERSION,
        "exportType": "scenario-audit",
        "exportedAt": "2026-12-10T00:00:00Z",
        "scenarioId": "s",
        "cityId": "boston",
        "planningMode": "benchmark_share",
        "scenarioEvidence": {},
        "evidenceSummary": {},
        "decisionInfluence": [],
        "scenario": {},
    }
    assert validate_scenario_audit_export(payload)["valid"] is True
