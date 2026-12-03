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
