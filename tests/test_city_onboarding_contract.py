from pathlib import Path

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


def test_los_angeles_recognizes_catalog_boundary_without_false_full_readiness():
    report = validate_city_onboarding(ROOT, "los-angeles")
    assert report["status"] == "upload_first"
    assert report["ready"] is False
    assert report["bundled"] is False
    assert report["capabilities"]["boundary"] is True
    assert report["capabilities"]["spectral"] is False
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
