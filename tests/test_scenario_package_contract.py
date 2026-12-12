import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def test_registered_package_manifests_declare_scenario_contract_versions():
    manifests = sorted((ROOT / "data" / "cities").glob("*/metadata/package_manifest.json"))
    assert manifests
    for path in manifests:
        payload = json.loads(path.read_text())
        assert payload["scenarioAuditContractVersion"] == "scenario-audit/1", path
        assert payload["scenarioSpatialContractVersion"] == "scenario-spatial/1", path
