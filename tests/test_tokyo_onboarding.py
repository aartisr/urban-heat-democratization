from pathlib import Path

from core.city_jurisdiction import jurisdiction_contract
from core.cities import get_city_profile, normalize_city_key
from core.city_onboarding_contract import validate_city_onboarding


ROOT = Path(__file__).parents[1]


def test_tokyo_identity_is_registered_as_upload_first_with_explicit_scope_choices():
    profile = get_city_profile("tokyo-japan")
    assert profile.key == "tokyo"
    assert profile.bundled is False
    assert profile.requires_uploaded_boundary is True
    options = profile.onboarding["jurisdictionOptions"]
    assert {option["id"] for option in options} == {
        "tokyo-metropolis",
        "tokyo-metropolis-mainland",
        "tokyo-23-wards",
        "named-tokyo-municipality",
        "greater-tokyo",
    }
    assert normalize_city_key("tokyo-to") == "tokyo"


def test_tokyo_requires_a_jurisdiction_decision_before_boundary_onboarding():
    jurisdiction = jurisdiction_contract(ROOT, "tokyo")
    assert jurisdiction["status"] == "missing"
    assert jurisdiction["selected"] is None
    assert jurisdiction["nextSteps"]

    onboarding = validate_city_onboarding(ROOT, "tokyo")
    assert onboarding["status"] == "upload_first"
    assert onboarding["ready"] is False
    assert onboarding["capabilities"]["catalog"] is True
    assert onboarding["capabilities"]["boundary"] is False
    assert onboarding["capabilities"]["spectral"] is False
    assert onboarding["capabilities"]["actionReadiness"] is False
    assert onboarding["capabilities"]["thermal"] is False
