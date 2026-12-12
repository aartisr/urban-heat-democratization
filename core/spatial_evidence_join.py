"""Shared joins between action surfaces and spectral bottleneck evidence."""

from __future__ import annotations

from typing import Any

CHEEGER_FIELDS = (
    "cheegerPriority", "cheeger_priority", "priority", "cheeger_boundary",
    "isCheegerBoundary", "cheeger_side", "cheeger_fiedler", "fiedler_leverage",
    "componentId", "spectralComponentId",
)


def feature_id(feature: dict[str, Any], properties: dict[str, Any], index: int) -> str:
    for key in ("cellId", "cell_id", "targetId", "id", "gridId"):
        value = feature.get(key, properties.get(key))
        if isinstance(value, (str, int)) and str(value).strip():
            return str(value).strip()
    return f"feature-{index}"


def geometry_bounds(geometry: object) -> tuple[float, float, float, float] | None:
    points: list[tuple[float, float]] = []

    def visit(value: object) -> None:
        if isinstance(value, list):
            if len(value) >= 2 and all(isinstance(item, (int, float)) for item in value[:2]):
                points.append((float(value[0]), float(value[1])))
            else:
                for child in value:
                    visit(child)

    if isinstance(geometry, dict):
        visit(geometry.get("coordinates"))
    if not points:
        return None
    return min(x for x, _ in points), min(y for _, y in points), max(x for x, _ in points), max(y for _, y in points)


def _positive_overlap(left: tuple[float, float, float, float] | None, right: tuple[float, float, float, float] | None) -> float:
    if left is None or right is None:
        return 0.0
    return max(0.0, min(left[2], right[2]) - max(left[0], right[0])) * max(0.0, min(left[3], right[3]) - max(left[1], right[1]))


def join_cheeger_properties(primary_features: list[dict[str, Any]], cheeger_features: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Enrich primary features by ID, then by positive-area geometry overlap."""
    by_id: dict[str, list[tuple[int, dict[str, Any]]]] = {}
    authorities: list[tuple[int, dict[str, Any], tuple[float, float, float, float] | None, float]] = []
    for index, feature in enumerate(cheeger_features):
        if not isinstance(feature, dict):
            continue
        properties = feature.get("properties") if isinstance(feature.get("properties"), dict) else {}
        identifier = feature_id(feature, properties, index)
        priority = properties.get("cheegerPriority", properties.get("cheeger_priority", properties.get("priority", 0)))
        score = float(priority) if isinstance(priority, (int, float)) and not isinstance(priority, bool) else 0.0
        by_id.setdefault(identifier, []).append((index, feature))
        authorities.append((index, feature, geometry_bounds(feature.get("geometry")), score))

    enriched: list[dict[str, Any]] = []
    for index, feature in enumerate(primary_features):
        if not isinstance(feature, dict):
            continue
        properties = feature.get("properties") if isinstance(feature.get("properties"), dict) else {}
        identifier = feature_id(feature, properties, index)
        candidates: list[tuple[float, float, int, dict[str, Any], str]] = []
        exact_matches = [] if identifier.startswith("feature-") else by_id.get(identifier, [])
        for candidate_index, candidate in exact_matches:
            candidate_properties = candidate.get("properties") if isinstance(candidate.get("properties"), dict) else {}
            priority = candidate_properties.get("cheegerPriority", candidate_properties.get("cheeger_priority", candidate_properties.get("priority", 0)))
            score = float(priority) if isinstance(priority, (int, float)) and not isinstance(priority, bool) else 0.0
            candidates.append((1.0, score, candidate_index, candidate, "cell_id"))
        if not candidates:
            primary_bounds = geometry_bounds(feature.get("geometry"))
            for candidate_index, candidate, candidate_bounds, score in authorities:
                overlap = _positive_overlap(primary_bounds, candidate_bounds)
                if overlap > 0:
                    candidates.append((overlap, score, candidate_index, candidate, "geometry_overlap"))
        if not candidates:
            enriched.append(feature)
            continue
        _, _, candidate_index, candidate, join_method = max(candidates, key=lambda item: (item[0], item[1], -item[2]))
        candidate_properties = candidate.get("properties") if isinstance(candidate.get("properties"), dict) else {}
        joined = dict(properties)
        for field in CHEEGER_FIELDS:
            if field in candidate_properties:
                joined[field] = candidate_properties[field]
        joined["cheegerJoinMethod"] = join_method
        joined["cheegerSourceFeatureId"] = feature_id(candidate, candidate_properties, candidate_index)
        enriched.append({**feature, "properties": joined})
    return enriched
