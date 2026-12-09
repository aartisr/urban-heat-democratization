import json
from pathlib import Path

from core.boundary_review_evidence import validate_boundary_review_evidence
from core.city_onboarding_contract import validate_city_onboarding
from core.city_release_contract import validate_city_release_state
from core.componentwise_overlay_validation import validate_candidates
from core.cities import get_city_profile


ROOT = Path(__file__).parents[1]


def test_london_is_registered_as_a_generic_greater_london_boundary_city():
    catalog = json.loads((ROOT / "data/city_catalog.json").read_text(encoding="utf-8"))
    record = next(city for city in catalog["cities"] if city["id"] == "london")
    profile = get_city_profile("london")
    report = validate_city_onboarding(ROOT, "london")

    assert profile.key == "london"
    assert profile.default_crs == "EPSG:27700"
    assert profile.bundled is False
    assert record["onboarding"]["jurisdictionRequired"] is True
    assert report["status"] == "upload_first"
    assert report["onboardingGates"]["boundaryPromotionStatus"] == "approved"
    assert report["capabilities"]["boundary"] is True
    assert report["onboardingGates"]["thermalAcquisitionStatus"] == "processing_approved"
    assert report["releaseStage"] == "upload_first"


def test_london_boundary_registration_is_approved_and_checksum_bound():
    promotion = json.loads(
        (ROOT / "data/cities/london/metadata/boundary_promotion.json").read_text(encoding="utf-8")
    )
    registration = json.loads(
        (ROOT / "data/cities/london/metadata/boundary_registration.json").read_text(encoding="utf-8")
    )
    assert promotion["status"] == "approved"
    assert all(review["decision"] == "approved" for review in promotion["reviews"])
    assert registration["canonicalArtifact"] == "data/cities/london/boundary/municipal_boundary.geojson"
    assert len(registration["canonicalSha256"]) == 64


def test_london_uses_a_geometry_selected_metric_crs_for_crosscheck():
    report = json.loads(
        (ROOT / "data/cities/london/metadata/boundary_crosscheck_report.json").read_text(encoding="utf-8")
    )
    assert report["localMetricCrs"] == "EPSG:32630"
    assert report["metrics"]["intersectionOverUnion"] > 0.98
    assert report["metrics"]["referenceCoveredByCandidate"] > 0.99


def test_london_reviewer_dossier_is_checksum_current_and_non_decisional():
    result = validate_boundary_review_evidence(
        ROOT,
        "london",
        ROOT / "data/cities/london/metadata/boundary_review_evidence.json",
    )
    assert result["valid"] is True
    assert result["errors"] == []


def test_london_scoped_release_is_checksum_bound_and_review_only():
    promotion = json.loads(
        (ROOT / "data/cities/london/metadata/thermal_promotion.json").read_text(encoding="utf-8")
    )
    manifest = json.loads(
        (ROOT / "data/cities/london/metadata/map_layers.json").read_text(encoding="utf-8")
    )
    assert promotion["status"] == "promoted"
    assert promotion["truthStatus"] == "reviewed_observed_thermal_evidence"
    assert manifest["reviewOnly"] is True
    assert set(manifest["layers"]) >= {"cheeger", "coolingAccess", "actionReadiness", "fiedlerPartition"}
    assert manifest["contract"]["promotionException"]["citywide"] is False


def test_london_componentwise_candidates_are_complete_but_not_promoted():
    result = validate_candidates(
        "london",
        ROOT / "data/cities/london/overlays/landsat_2025_componentwise_candidate",
        ROOT / "data/cities/london/boundary/municipal_boundary.geojson",
    )
    assert result["valid"] is True
    assert result["outputsPromoted"] is False
    assert set(result["featureCounts"]) == {"heatmap", "cooling", "cheeger", "action"}


def test_london_scoped_review_release_is_valid_and_not_citywide():
    release = validate_city_release_state(ROOT, "london")
    assert release["valid"] is True
    assert release["mode"] == "scoped_review"
    assert release["capabilities"] == {
        "boundary": True,
        "thermal": True,
        "spectral": True,
        "actionReadiness": True,
    }
    manifest = json.loads(
        (ROOT / "data/cities/london/metadata/map_layers.json").read_text(encoding="utf-8")
    )
    assert manifest["reviewOnly"] is True
    assert manifest["contract"]["promotionException"]["citywide"] is False


def test_london_action_readiness_values_are_derived_for_valid_cells():
    payload = json.loads(
        (ROOT / "data/cities/london/overlays/landsat_2025_componentwise_candidate/action_readiness_candidate.geojson").read_text(encoding="utf-8")
    )
    values = [feature["properties"]["street_intervention_signal"] for feature in payload["features"]]
    assert max(values) > 0
    assert sum(value != 0 for value in values) > len(values) * 0.9
    assert all(0 <= value <= 100 for value in values)
