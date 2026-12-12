"""Canonical contract for spatial targets shared by API, atlas, and scenarios."""

from __future__ import annotations

from math import isfinite
from typing import Any

MAX_TARGETS = 256
SCENARIO_SPATIAL_CONTRACT_VERSION = "scenario-spatial/1"


def validate_scenario_spatial_catalog(payload: object, *, max_targets: int = MAX_TARGETS) -> list[str]:
    """Return contract violations; callers must fail closed on any error."""
    errors: list[str] = []
    if not isinstance(payload, dict):
        return ["catalog must be an object"]
    if payload.get("schemaVersion") != 1:
        errors.append("catalog schemaVersion must be 1")
    if payload.get("contractVersion") != SCENARIO_SPATIAL_CONTRACT_VERSION:
        errors.append(f"catalog contractVersion must be {SCENARIO_SPATIAL_CONTRACT_VERSION}")
    cities = payload.get("cities")
    if not isinstance(cities, dict) or not cities:
        return errors + ["catalog cities must be a non-empty object"]
    for city_id, city in cities.items():
        prefix = f"cities.{city_id}"
        if not isinstance(city_id, str) or not isinstance(city, dict):
            errors.append(f"{prefix} must be an object")
            continue
        targets = city.get("targets")
        if not isinstance(targets, list) or not targets:
            errors.append(f"{prefix}.targets must be non-empty")
            continue
        if len(targets) > max_targets:
            errors.append(f"{prefix}.targets exceeds {max_targets}")
        if city.get("targetCount") != len(targets):
            errors.append(f"{prefix}.targetCount must equal target length")
        ids: set[str] = set()
        for index, target in enumerate(targets):
            label = f"{prefix}.targets[{index}]"
            if not isinstance(target, dict):
                errors.append(f"{label} must be an object")
                continue
            target_id = target.get("target_id")
            if not isinstance(target_id, str) or not target_id.startswith(f"{city_id}:"):
                errors.append(f"{label}.target_id must be city-scoped")
            elif target_id in ids:
                errors.append(f"{label}.target_id is duplicated")
            else:
                ids.add(target_id)
            score = target.get("action_readiness_score")
            if not isinstance(score, (int, float)) or isinstance(score, bool) or not 0 <= score <= 100:
                errors.append(f"{label}.action_readiness_score must be in [0, 100]")
            bounds = target.get("geometry_bounds")
            if not isinstance(bounds, list) or len(bounds) != 4 or not all(isinstance(value, (int, float)) and not isinstance(value, bool) and isfinite(float(value)) for value in bounds) or not (bounds[0] < bounds[2] and bounds[1] < bounds[3]):
                errors.append(f"{label}.geometry_bounds must be finite [minX, minY, maxX, maxY]")
            if not isinstance(target.get("source_feature_id"), str) or not target["source_feature_id"]:
                errors.append(f"{label}.source_feature_id is required")
        if city.get("truthStatus") not in ("promoted_evidence", "derived_planning_proxy", "coverage_constrained_review"):
            errors.append(f"{prefix}.truthStatus is not a recognized release status")
    return errors
