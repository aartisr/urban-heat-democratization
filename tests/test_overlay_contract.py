import json
from pathlib import Path


ROOT = Path(__file__).parents[1]


def _features(path: str):
    payload = json.loads((ROOT / path).read_text(encoding="utf-8"))
    return payload["features"]


def test_bundled_overlay_geometries_are_nonempty_and_within_boston_boundary_envelope():
    boundary = _features("data/boston_boundary_precise.geojson")
    boundary_points = [point for feature in boundary for ring in feature["geometry"]["coordinates"] for point in ring]
    envelope = (
        min(point[0] for point in boundary_points),
        min(point[1] for point in boundary_points),
        max(point[0] for point in boundary_points),
        max(point[1] for point in boundary_points),
    )
    for path in ["data/boston_research_cheeger_bottleneck.geojson", "data/boston_research_cooling_access_cells.geojson"]:
        features = _features(path)
        assert features
        for feature in features:
            assert feature["geometry"]["coordinates"]
            for ring in feature["geometry"]["coordinates"]:
                for lng, lat in ring:
                    tolerance = 1e-4
                    assert envelope[0] - tolerance <= lng <= envelope[2] + tolerance
                    assert envelope[1] - tolerance <= lat <= envelope[3] + tolerance


def test_bundled_overlay_scores_use_distinct_declared_domains():
    heat = _features("data/boston_research_cheeger_bottleneck.geojson")
    access = _features("data/boston_research_cooling_access_cells.geojson")
    heat_scores = [float(feature["properties"]["cheeger_priority"]) for feature in heat]
    access_scores = [float(feature["properties"]["cooling_access_score"]) for feature in access]
    assert all(0 <= score <= 100 for score in heat_scores)
    assert all(0 <= score <= 100 for score in access_scores)
    assert len(set(heat_scores)) > 1
    assert len(set(access_scores)) > 1
