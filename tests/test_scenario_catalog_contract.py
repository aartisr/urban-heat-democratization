import json
from pathlib import Path

from core.scenario_spatial_contract import SCENARIO_SPATIAL_CONTRACT_VERSION, validate_scenario_spatial_catalog


ROOT = Path(__file__).resolve().parents[1]


def test_every_catalog_city_preserves_spectral_targets():
    payload = json.loads((ROOT / "data" / "scenario_spatial_catalog.json").read_text())
    cities = payload["cities"]

    assert cities
    for city_id, city in cities.items():
        targets = city.get("targets", [])
        assert targets, f"{city_id} has no scenario targets"
        spectral_targets = [target for target in targets if float(target.get("cheeger_priority") or 0) > 0]
        assert spectral_targets, f"{city_id} lost all Cheeger-governed targets"
        assert all(target.get("geometry_bounds") for target in targets)
        assert all(target.get("source_feature_id") for target in targets)


def test_catalog_is_bounded_and_deterministic_for_deployment():
    payload = json.loads((ROOT / "data" / "scenario_spatial_catalog.json").read_text())
    for city_id, city in payload["cities"].items():
        assert city["targetCount"] <= 256, city_id
        ids = [target["target_id"] for target in city["targets"]]
        assert len(ids) == len(set(ids)), city_id


def test_catalog_passes_the_runtime_contract():
    payload = json.loads((ROOT / "data" / "scenario_spatial_catalog.json").read_text())
    assert validate_scenario_spatial_catalog(payload) == []
    assert payload["contractVersion"] == SCENARIO_SPATIAL_CONTRACT_VERSION
