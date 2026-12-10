from pathlib import Path

from core.city_release_contract import validate_all_city_release_states, validate_city_release_state
from core.cities import list_city_profiles


ROOT = Path(__file__).parents[1]


def test_every_catalog_city_obeys_one_release_state_contract():
    result = validate_all_city_release_states(ROOT)
    assert result["valid"] is True, result["errors"]
    assert result["cityCount"] == len(list_city_profiles())


def test_bengaluru_exposes_only_its_registered_reviewed_layers():
    result = validate_city_release_state(ROOT, "bangalore")
    assert result["mode"] == "full_study"
    assert result["capabilities"] == {"boundary": True, "thermal": True, "spectral": True, "actionReadiness": True}


def test_every_catalog_bundled_city_has_a_valid_release_capability_set():
    for profile in list_city_profiles():
        if not profile.bundled:
            continue
        result = validate_city_release_state(ROOT, profile.key)
        assert result["valid"] is True, (profile.key, result["errors"])
        assert result["capabilities"]["boundary"] is True
        assert result["capabilities"]["thermal"] is True
