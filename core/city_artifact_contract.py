"""Canonical city manifest and released-artifact contract.

This module is deliberately small and dependency-free.  Every runtime and
validator should use it to interpret ``map_layers.json``.  The adapter keeps
the repository honest while allowing existing, legacy manifests to be read
without silently promoting their unfinished layers.
"""

from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
from typing import Any


CANONICAL_LAYER_ROLES = frozenset({
    "cheeger",
    "coolingAccess",
    "actionReadiness",
    "graphCoolingAccess",
    "fiedlerPartition",
    "observedHeat",
})

_LEGACY_ROLE_BY_ID = {
    "heatmap": "observedHeat",
    "observed-heat": "observedHeat",
    "cooling": "coolingAccess",
    "cooling_access": "coolingAccess",
    "cheeger": "cheeger",
    "cheeger_bottleneck": "cheeger",
    "action_readiness": "actionReadiness",
}


@dataclass(frozen=True)
class ManifestContract:
    """A normalized manifest view shared by all city consumers."""

    city_id: str
    boundary: str | None
    layers: dict[str, str]
    thermal_metadata: str | None
    review_only: bool
    legacy: bool
    warnings: tuple[str, ...] = ()


def _city_relative_path(city_id: str, value: object) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return None
    value = value.strip()
    if value.startswith("data/"):
        return value
    return f"data/cities/{city_id}/{value.lstrip('/')}"


def normalize_layer_map(city_id: str, raw_layers: object) -> tuple[dict[str, str], bool, list[str]]:
    """Normalize canonical and legacy layer declarations into role -> path."""
    if isinstance(raw_layers, dict):
        layers: dict[str, str] = {}
        warnings: list[str] = []
        for role, value in raw_layers.items():
            if role not in CANONICAL_LAYER_ROLES:
                warnings.append(f"Unknown layer role {role!r} is ignored.")
                continue
            path = _city_relative_path(city_id, value)
            if path is None:
                warnings.append(f"Layer {role!r} has no usable path.")
                continue
            layers[role] = path
        return layers, False, warnings

    if isinstance(raw_layers, list):
        layers = {}
        warnings = ["Legacy layer-list manifest detected; migrate to a keyed layer object."]
        for item in raw_layers:
            if not isinstance(item, dict):
                warnings.append("Legacy layer entry is not an object.")
                continue
            role = _LEGACY_ROLE_BY_ID.get(str(item.get("id", "")).strip().lower())
            path = _city_relative_path(city_id, item.get("path"))
            if role is None:
                warnings.append(f"Legacy layer id {item.get('id')!r} has no canonical role.")
            elif path is None:
                warnings.append(f"Legacy layer {role!r} has no usable path.")
            else:
                layers.setdefault(role, path)
        return layers, True, warnings

    return {}, False, ["Manifest layers must be a keyed object or a legacy descriptor list."]


def load_manifest(repo_root: Path, city_id: str) -> tuple[ManifestContract | None, list[str]]:
    path = repo_root / "data" / "cities" / city_id / "metadata" / "map_layers.json"
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        return None, [f"Map manifest is unreadable: {exc}"]
    if not isinstance(payload, dict):
        return None, ["Map manifest must be a JSON object."]
    errors: list[str] = []
    if payload.get("cityId") != city_id:
        errors.append("Map manifest cityId does not match the canonical city id.")
    if payload.get("schemaVersion") not in (None, 1):
        errors.append("Map manifest schemaVersion must be 1.")
    layers, legacy, warnings = normalize_layer_map(city_id, payload.get("layers"))
    boundary = _city_relative_path(city_id, payload.get("boundary"))
    # The legacy shape used an object for boundary during initialization.
    if boundary is None and isinstance(payload.get("boundary"), dict):
        boundary = _city_relative_path(city_id, payload["boundary"].get("path"))
    thermal_metadata = _city_relative_path(city_id, payload.get("thermalMetadata"))
    return ManifestContract(
        city_id=city_id,
        boundary=boundary,
        layers=layers,
        thermal_metadata=thermal_metadata,
        review_only=payload.get("reviewOnly") is True,
        legacy=legacy,
        warnings=tuple(warnings),
    ), errors


def validate_manifest_artifacts(repo_root: Path, city_id: str) -> dict[str, Any]:
    """Validate paths, GeoJSON payloads, and capability fields for one city."""
    root = repo_root.resolve()
    city_root = (root / "data" / "cities" / city_id).resolve()
    manifest, errors = load_manifest(root, city_id)
    warnings = list(manifest.warnings) if manifest else []
    if manifest is None:
        return {"cityId": city_id, "valid": False, "errors": errors, "warnings": warnings, "layers": {}, "capabilities": {}}

    def resolve(rel: str | None) -> Path | None:
        if not rel:
            return None
        candidate = (root / rel).resolve()
        return candidate if candidate.is_relative_to(city_root) else None

    def check_file(label: str, rel: str | None, *, geojson: bool = False) -> None:
        candidate = resolve(rel)
        if candidate is None or not candidate.is_file():
            errors.append(f"{label} must resolve to a file inside its city root.")
            return
        if geojson:
            try:
                payload = json.loads(candidate.read_text(encoding="utf-8"))
            except (OSError, ValueError) as exc:
                errors.append(f"{label} is not readable GeoJSON: {exc}")
                return
            features = payload.get("features") if isinstance(payload, dict) else None
            if payload.get("type") != "FeatureCollection" or not isinstance(features, list) or not features:
                errors.append(f"{label} must be a non-empty GeoJSON FeatureCollection.")

    check_file("Boundary", manifest.boundary, geojson=True)
    if manifest.thermal_metadata:
        check_file("Thermal metadata", manifest.thermal_metadata)
    for role, rel in manifest.layers.items():
        check_file(f"Layer {role}", rel, geojson=rel.lower().endswith(('.geojson', '.json')) and role != "graphCoolingAccess")

    if manifest.review_only and any("candidate" in path.lower() for path in manifest.layers.values()):
        warnings.append("Review-only layers are explicitly scoped candidates; they are not citywide production surfaces.")
    action_path = manifest.layers.get("actionReadiness")
    if action_path:
        action = resolve(action_path)
        if action and action.is_file():
            try:
                payload = json.loads(action.read_text(encoding="utf-8"))
                values = [
                    feature.get("properties", {}).get("street_intervention_signal")
                    for feature in payload.get("features", [])
                    if isinstance(feature, dict)
                ]
                if not values or not all(isinstance(value, (int, float)) and 0 <= value <= 100 for value in values):
                    errors.append("Action-readiness layer must contain numeric street_intervention_signal values in [0, 100].")
            except (OSError, ValueError):
                pass

    derived_action = False
    cooling_path = resolve(manifest.layers.get("coolingAccess"))
    if cooling_path and cooling_path.is_file():
        try:
            cooling_payload = json.loads(cooling_path.read_text(encoding="utf-8"))
            cooling_features = cooling_payload.get("features", []) if isinstance(cooling_payload, dict) else []
            derived_action = bool(cooling_features) and all(
                isinstance(feature, dict)
                and isinstance(feature.get("properties", {}).get("temperatureC"), (int, float))
                and isinstance(
                    feature.get("properties", {}).get("coolingAccessScore", feature.get("properties", {}).get("cooling_access_score")),
                    (int, float),
                )
                for feature in cooling_features
            )
        except (OSError, ValueError):
            derived_action = False
    capabilities = {
        "boundary": bool(manifest.boundary),
        "thermal": bool(manifest.thermal_metadata),
        "spectral": bool(manifest.layers.get("cheeger") and manifest.layers.get("coolingAccess")),
        "actionReadiness": bool(manifest.layers.get("actionReadiness") or (manifest.layers.get("graphCoolingAccess") and manifest.layers.get("coolingAccess")) or derived_action),
    }
    return {
        "cityId": city_id,
        "valid": not errors,
        "errors": errors,
        "warnings": warnings,
        "legacy": manifest.legacy,
        "layers": dict(manifest.layers),
        "capabilities": capabilities,
    }
