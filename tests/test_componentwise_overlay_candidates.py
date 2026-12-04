from pathlib import Path


ROOT = Path(__file__).parents[1]


def test_componentwise_overlay_generator_preserves_non_promotion_and_scope():
    source = (ROOT / "scripts/build_componentwise_overlay_candidates.py").read_text(encoding="utf-8")
    assert '"outputsPromoted": False' in source
    assert '"citywide": False' in source
    assert "componentwise_candidate_not_promoted" in source
    assert "componentId" in source
    assert "lambda2" in source
    assert "intersection(boundary)" in source
    assert "transform_wgs84" in source
    assert "observed-thermal-component-candidate" in source
    assert "cooling-access-component-candidate" in source


def test_makefile_exposes_reusable_componentwise_overlay_target():
    makefile = (ROOT / "Makefile").read_text(encoding="utf-8")
    assert "build-city-componentwise-overlays" in makefile


def test_candidate_validator_enforces_scope_and_promotion_gate():
    source = (ROOT / "scripts/validate_componentwise_overlay_candidates.py").read_text(encoding="utf-8")
    assert "outputsPromoted" in source
    assert "citywide" in source
    assert "componentId" in source
    assert "difference(boundary)" in source
    assert "Heatmap and cooling candidate feature counts must be aligned" in source
    assert "validate-city-overlay-candidates" in (ROOT / "Makefile").read_text(encoding="utf-8")


def test_action_readiness_candidate_uses_shared_deterministic_formula():
    source = (ROOT / "scripts/build_action_readiness_candidate.py").read_text(encoding="utf-8")
    assert "0.6 * heat_need + 0.4 * cooling_constraint" in source
    assert "street_intervention_signal" in source
    assert '"outputsPromoted": False' in source
    assert '"truthStatus": "derived_candidate"' in source
    assert "alignment mismatch" in source
