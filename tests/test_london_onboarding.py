import json
from pathlib import Path

from core.boundary_review_evidence import validate_boundary_review_evidence
from core.city_onboarding_contract import validate_city_onboarding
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
    assert report["onboardingGates"]["thermalAcquisitionStatus"] == "research"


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
