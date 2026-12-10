import json
from pathlib import Path

from core.scenario_audit_contract import validate_scenario_audit_export


def test_invalid_audit_fixtures_are_rejected():
    path = Path(__file__).parent / "fixtures" / "scenario_audit_invalid_payloads.json"
    fixtures = json.loads(path.read_text(encoding="utf-8"))

    for fixture in fixtures:
        result = validate_scenario_audit_export(fixture["payload"])
        assert result["valid"] is False, fixture["name"]
        assert result["errors"], fixture["name"]
