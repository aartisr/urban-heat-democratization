from pathlib import Path

import pytest

import core.city_experience as city_experience
from core.city_onboarding_contract import validate_city_onboarding
from core.city_maps import city_map_payload


ROOT = Path(__file__).parents[1]


def test_boston_is_full_study_ready():
    report = validate_city_onboarding(ROOT, "boston")
    assert report["status"] == "ready"
    assert report["ready"] is True
    assert report["capabilities"] == {"catalog": True, "boundary": True, "spectral": True, "actionReadiness": True, "thermal": True}
    assert report["errors"] == []


def test_new_york_is_full_study_ready_after_evidence_registration():
    report = validate_city_onboarding(ROOT, "nyc")
    assert report["cityId"] == "new-york-city"
    assert report["status"] == "ready"
    assert report["ready"] is True
    assert report["errors"] == []
    assert report["capabilities"] == {"catalog": True, "boundary": True, "spectral": True, "actionReadiness": True, "thermal": True}
    assert report["nextSteps"] == []


def test_unknown_city_is_also_upload_first_and_never_inherits_boston():
    report = validate_city_onboarding(ROOT, "fictional-city")
    assert report["cityId"] == "fictional-city"
    assert report["status"] == "upload_first"
    assert report["capabilities"]["spectral"] is False
    assert report["capabilities"]["thermal"] is False


def test_los_angeles_is_ready_for_review_without_false_promotion():
    report = validate_city_onboarding(ROOT, "los-angeles")
    assert report["status"] == "ready"
    assert report["ready"] is True
    assert report["bundled"] is True
    assert report["capabilities"]["boundary"] is True
    assert report["capabilities"]["spectral"] is True
    assert report["capabilities"]["thermal"] is True
    boundary_check = next(check for check in report["checks"] if check["id"] == "boundary")
    assert boundary_check["status"] == "ready"
    assert "data/cities/los-angeles/boundary/municipal_boundary.geojson" in boundary_check["detail"]
    assert {item["label"] for item in report["candidateEvidence"]} == {
        "Observed-derived thermal candidate",
        "Component-wise spectral and action candidates",
    }
    assert all(item["status"] == "review_required" for item in report["candidateEvidence"])


def test_los_angeles_map_uses_thermal_source_manifest_not_scene_inventory():
    payload = city_map_payload("los-angeles")
    assert payload["boundaryGeojson"] is not None
    assert len(payload["thermalSources"]) == 1
    assert payload["thermalSources"][0]["id"] == "landsat-summer-2024-median-composite"
    assert "does not yet have a local GeoJSON analysis bundle" not in payload["narrative"]


def test_los_angeles_review_map_integrates_all_candidate_layers_without_promotion():
    payload = city_map_payload("los-angeles")
    assert len(payload["thermalSources"]) == 1
    assert payload["fullHeatZoneCount"] == 8
    assert payload["fullAccessZoneCount"] == 13548
    assert payload["heatGeojson"]["features"]
    assert payload["accessGeojson"]["features"]
    assert payload["actionReadinessGeojson"]["features"]
    assert payload["fiedlerPartitionGeojson"]["features"]
    assert payload["fullFiedlerPartitionCount"] == 13548
    assert payload["overlayAssets"]["coolingAccessUrl"].endswith("cooling_candidate.geojson")
    assert payload["overlayAssets"]["cheegerUrl"].endswith("cheeger_candidate.geojson")
    assert payload["overlayAssets"]["actionReadinessUrl"].endswith("action_readiness_candidate.geojson")
    assert payload["truthMode"]["interpretationStatus"] == "derived_candidate"
    assert "coverage-constrained" in payload["truthMode"]["headline"]
    assert "not yet a citywide ranking" in payload["truthMode"]["caution"]


def test_los_angeles_cheeger_provenance_distinguishes_fiedler_side_from_boundary_cells():
    metadata = __import__("json").loads((ROOT / "data/cities/los-angeles/overlays/landsat_summer_2024_componentwise_candidate/overlay_candidate_metadata.json").read_text())
    components = metadata["spectralComponents"]
    assert sum(component["cheegerBoundaryCellCount"] for component in components) == 8
    assert components[0]["fiedlerSetSize"] == components[0]["fiedlerCutSize"] == 12800
    assert components[0]["cheegerCutEdgeCount"] == 3
    assert all(component["cheegerBoundaryCellCount"] > 0 for component in components)


@pytest.mark.parametrize("city_id", ("boston", "new-york-city", "chicago", "los-angeles"))
def test_every_city_with_thermal_registration_resolves_the_source_manifest(city_id: str):
    experience = city_experience.resolve_city_experience(city_id)
    assert experience.thermal_metadata_artifact_id is not None
    thermal_path = city_experience.artifact_path(ROOT, experience.thermal_metadata_artifact_id)
    assert thermal_path is not None
    assert thermal_path.name == "thermal_sources.json"
    assert thermal_path.parent.name == "metadata"


def test_thermal_manifest_selection_is_order_independent(monkeypatch):
    original = city_experience.CITY_ARTIFACTS["los-angeles"]
    monkeypatch.setitem(city_experience.CITY_ARTIFACTS, "los-angeles", tuple(reversed(original)))
    experience = city_experience.resolve_city_experience("los-angeles")
    thermal_path = city_experience.artifact_path(ROOT, experience.thermal_metadata_artifact_id or "")
    assert thermal_path is not None
    assert thermal_path.as_posix().endswith("data/cities/los-angeles/metadata/thermal_sources.json")


@pytest.mark.parametrize("city_id", ("boston", "new-york-city", "chicago", "los-angeles"))
def test_registered_boundary_and_thermal_cities_never_use_generic_placeholder(city_id: str):
    payload = city_map_payload(city_id)
    assert payload["boundaryGeojson"] is not None
    assert payload["thermalSources"]
    assert "does not yet have a local GeoJSON analysis bundle" not in payload["narrative"]
