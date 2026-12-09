import json
from pathlib import Path

from core.boundary_review_evidence import validate_boundary_review_evidence
from core.city_onboarding_contract import validate_city_onboarding
from core.cities import get_city_profile


ROOT = Path(__file__).parents[1]


def test_london_is_registered_as_a_generic_greater_london_upload_first_city():
    catalog = json.loads((ROOT / "data/city_catalog.json").read_text(encoding="utf-8"))
    record = next(city for city in catalog["cities"] if city["id"] == "london")
    profile = get_city_profile("london")
    report = validate_city_onboarding(ROOT, "london")

    assert profile.key == "london"
    assert profile.default_crs == "EPSG:27700"
    assert profile.bundled is False
    assert record["onboarding"]["jurisdictionRequired"] is True
    assert report["status"] == "upload_first"
    assert report["onboardingGates"]["boundaryPromotionStatus"] == "review_required"
    assert report["capabilities"]["boundary"] is False


def test_london_pending_boundary_candidate_is_contract_valid_but_not_promoted():
    promotion = json.loads(
        (ROOT / "data/cities/london/metadata/boundary_promotion.json").read_text(encoding="utf-8")
    )
    assert promotion["status"] == "review_required"
    assert all(review["decision"] == "pending" for review in promotion["reviews"])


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
