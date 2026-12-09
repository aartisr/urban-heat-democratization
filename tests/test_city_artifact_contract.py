from pathlib import Path

from core.city_artifact_contract import load_manifest, normalize_layer_map, validate_manifest_artifacts


ROOT = Path(__file__).parents[1]


def test_legacy_layer_descriptors_normalize_without_inventing_capabilities():
    layers, legacy, warnings = normalize_layer_map(
        "example",
        [{"id": "heatmap", "path": "overlays/promoted/heatmap.geojson"}],
    )
    assert legacy is True
    assert layers == {"observedHeat": "data/cities/example/overlays/promoted/heatmap.geojson"}
    assert warnings


def test_every_catalog_manifest_uses_one_runtime_artifact_contract():
    for city_id in ("boston", "new-york-city", "chicago", "los-angeles", "houston", "bengaluru", "london"):
        report = validate_manifest_artifacts(ROOT, city_id)
        assert report["valid"], (city_id, report["errors"])
        assert report["capabilities"]["boundary"] is True
        assert report["capabilities"]["thermal"] is True


def test_london_manifest_is_explicitly_review_only():
    manifest, errors = load_manifest(ROOT, "london")
    assert not errors
    assert manifest is not None
    assert manifest.review_only is True
    assert manifest.layers["actionReadiness"].endswith("action_readiness_candidate.geojson")
