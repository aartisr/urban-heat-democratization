"""Build the compact spatial target contract used by deployed scenarios.

The browser receives full GeoJSON for rendering.  The API receives this
small catalog instead, so serverless packaging never needs the large overlay
files while scenario records retain the same target lineage and bounds.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import sys
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from core.city_strategies import benchmark_scenario
from core.spatial_evidence_join import geometry_bounds, join_cheeger_properties
from core.scenario_spatial_contract import SCENARIO_SPATIAL_CONTRACT_VERSION, validate_scenario_spatial_catalog

MAX_TARGETS = 256


def number(properties: dict[str, Any], *keys: str) -> float | None:
    for key in keys:
        value = properties.get(key)
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            return float(value)
    return None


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


def derive_action_readiness(graph: dict[str, Any] | None, cooling: dict[str, Any] | None) -> dict[str, Any] | None:
    graph_features = [feature for feature in (graph or {}).get("features", []) if isinstance(feature, dict)]
    cooling_features = [feature for feature in (cooling or {}).get("features", []) if isinstance(feature, dict)]
    if not graph_features or len(graph_features) != len(cooling_features):
        return None
    temperatures = [number(feature.get("properties", {}), "temperatureC", "temp_c", "lst") for feature in graph_features]
    finite = [value for value in temperatures if value is not None]
    if not finite:
        return None
    minimum, maximum = min(finite), max(finite)
    span = maximum - minimum
    features: list[dict[str, Any]] = []
    for index, (source, access_source) in enumerate(zip(graph_features, cooling_features)):
        properties = source.get("properties") if isinstance(source.get("properties"), dict) else {}
        access_properties = access_source.get("properties") if isinstance(access_source.get("properties"), dict) else {}
        temperature = number(properties, "temperatureC", "temp_c", "lst")
        access = number(access_properties, "coolingAccessScore", "cooling_access_score", "cooling_access")
        if temperature is None or access is None or not isinstance(source.get("geometry"), dict):
            continue
        heat_need = 50.0 if span == 0 else (temperature - minimum) / span * 100.0
        features.append({**source, "id": f"action-readiness-{index}", "properties": {**properties, "overlayType": "action_readiness", "truthStatus": "derived", "street_intervention_signal": round(max(0.0, min(100.0, 0.6 * heat_need + 0.4 * (100.0 - access))), 2), "temperatureC": temperature, "coolingAccessScore": access}})
    return {"type": "FeatureCollection", "features": features} if features else None


def read_json(path: Path) -> dict[str, Any] | None:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return payload if isinstance(payload, dict) else None


def checksum(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def candidate_paths(city_id: str) -> list[Path]:
    catalog = read_json(ROOT / "data" / "artifact_catalog.json") or {}
    rows = catalog.get("cities", {}).get(city_id, []) if isinstance(catalog.get("cities"), dict) else []
    return [ROOT / str(row["relativePath"]) for row in rows if isinstance(row, dict) and row.get("kind") == "geojson" and isinstance(row.get("relativePath"), str)]


def choose(city_id: str, manifest: dict[str, Any], role: str, tokens: tuple[str, ...]) -> Path | None:
    registered = manifest.get("layers", {}).get(role) if isinstance(manifest.get("layers"), dict) else None
    if isinstance(registered, str):
        path = ROOT / registered
        if path.is_file():
            return path
    paths = candidate_paths(city_id)
    matches = [path for path in paths if all(token in path.name.lower() or token in str(path.parent).lower() for token in tokens)]
    return matches[0] if matches else None


def effective_action(city_id: str, manifest: dict[str, Any]) -> tuple[dict[str, Any] | None, Path | None, str]:
    action_path = choose(city_id, manifest, "actionReadiness", ("action", "readiness"))
    if action_path:
        payload = read_json(action_path)
        if payload and isinstance(payload.get("features"), list):
            cheeger_path = choose(city_id, manifest, "cheeger", ("cheeger",))
            cheeger_payload = read_json(cheeger_path) if cheeger_path else None
            if cheeger_payload and isinstance(cheeger_payload.get("features"), list):
                payload["features"] = join_cheeger_properties(payload["features"], cheeger_payload["features"])
            return payload, action_path, "actionReadiness"

    graph_path = choose(city_id, manifest, "graphCoolingAccess", ("graph",)) or choose(city_id, manifest, "observedHeat", ("heatmap",))
    cooling_path = choose(city_id, manifest, "coolingAccess", ("cooling",))
    graph = read_json(graph_path) if graph_path else None
    cooling = read_json(cooling_path) if cooling_path else None
    # Some promoted cooling surfaces already carry the observed temperature
    # and are the canonical source used by the request-time resolver.
    if isinstance(cooling, dict) and isinstance(cooling.get("features"), list) and cooling.get("features"):
        first_properties = cooling["features"][0].get("properties", {}) if isinstance(cooling["features"][0], dict) else {}
        if isinstance(first_properties, dict) and any(key in first_properties for key in ("temperatureC", "temp_c", "lst")):
            graph = cooling
    if graph_path is None and graph is not cooling:
        graph_path = choose(city_id, manifest, "cheeger", ("cheeger",))
        graph = read_json(graph_path) if graph_path else graph
    derived = derive_action_readiness(graph, cooling)
    if derived and cooling_path:
        # The fine cooling grid is the geometry source, while the Cheeger
        # artifact is the bottleneck authority. Join the spectral priority by
        # canonical source cell ID so the static catalog makes the same
        # Cheeger-aware placement decision as the API resolver.
        cheeger_path = choose(city_id, manifest, "cheeger", ("cheeger",))
        cheeger_payload = read_json(cheeger_path) if cheeger_path else None
        if cheeger_payload and isinstance(cheeger_payload.get("features"), list):
            derived["features"] = join_cheeger_properties(derived["features"], cheeger_payload["features"])
        return derived, cooling_path, "coolingAccess"
    return None, None, "actionReadiness"


def build_city(city_id: str, *, bundled: bool) -> dict[str, Any] | None:
    manifest = read_json(ROOT / "data" / "cities" / city_id / "metadata" / "map_layers.json") or {"layers": {}}
    payload, source_path, role = effective_action(city_id, manifest)
    if payload is None or source_path is None:
        return None
    source_checksum = checksum(source_path)
    rows: list[dict[str, Any]] = []
    for index, feature in enumerate(payload.get("features", [])):
        if not isinstance(feature, dict) or not isinstance(feature.get("properties"), dict):
            continue
        properties = feature["properties"]
        score = number(properties, "street_intervention_signal", "actionReadinessScore")
        bounds = geometry_bounds(feature.get("geometry"))
        if score is None or not 0 <= score <= 100 or bounds is None:
            continue
        source_feature_id = feature_id(feature, properties, index)
        rows.append({
            "target_id": f"{city_id}:{source_checksum[:12]}:{source_feature_id}",
            "source_feature_id": source_feature_id,
            "component_id": str(properties.get("componentId") or properties.get("spectralComponentId") or "unscoped"),
            "action_readiness_score": round(score, 4),
            "action_readiness_class": properties.get("actionReadinessClass") or properties.get("priority_class") or properties.get("access_class"),
            "cooling_access_score": number(properties, "coolingAccessScore", "cooling_access_score", "cooling_access"),
            "cheeger_priority": number(properties, "cheegerPriority", "cheeger_priority", "priority"),
            "fiedler_leverage": number(properties, "fiedlerLeverage", "fiedler_leverage"),
            "source_artifact_id": role,
            "source_checksum": source_checksum,
            "truth_status": str(properties.get("truthStatus") or "derived_planning_proxy"),
            "geometry_bounds": list(bounds),
        })
    rows.sort(key=lambda row: (-row["action_readiness_score"], row["component_id"], row["target_id"]))
    # Preserve both the strongest readiness cells and the strongest governed
    # Cheeger bottleneck cells. A readiness-only top-N truncation can discard
    # the cut entirely, making the scenario look spatially plausible while
    # no longer being influenced by spectral bottleneck evidence.
    cheeger_rows = sorted(
        (row for row in rows if float(row.get("cheeger_priority") or 0) > 0),
        key=lambda row: (-float(row.get("cheeger_priority") or 0), -row["action_readiness_score"], row["target_id"]),
    )
    action_quota = max(1, int(MAX_TARGETS * 0.75)) if cheeger_rows else MAX_TARGETS
    selected_rows = {row["target_id"]: row for row in rows[:action_quota]}
    selected_rows.update({row["target_id"]: row for row in cheeger_rows[: MAX_TARGETS - action_quota]})
    rows = sorted(selected_rows.values(), key=lambda row: (-row["action_readiness_score"], row["component_id"], row["target_id"]))[:MAX_TARGETS]
    if not rows:
        return None
    catalog_payload = {
        "schemaVersion": 1,
        "contractVersion": SCENARIO_SPATIAL_CONTRACT_VERSION,
        "ruleVersion": "spectral-action-v1",
        "sourceArtifactId": role,
        "sourceChecksum": source_checksum,
        "truthStatus": "promoted_evidence",
        "targetCount": len(rows),
        "targets": rows,
        "limitations": [
            "Spatial targets are served from compact metadata; full overlay geometry remains a browser asset.",
            "Action Readiness is a derived comparative investigation priority, not a measured temperature or health outcome.",
            "Targets identify evidence-backed investigation cells; they do not establish ownership, feasibility, approval, procurement, or an installed project.",
        ],
    }
    interventions_payload = read_json(ROOT / "data" / "intervention_catalog.json") or {}
    cost_sources_payload = read_json(ROOT / "data" / "cost_sources.json") or {}
    interventions = [dict(item) for item in interventions_payload.get("interventions", []) if isinstance(item, dict)] if isinstance(interventions_payload.get("interventions"), list) else []
    unit_cost_payload = read_json(ROOT / "data" / "intervention_unit_costs.json") or {}
    unit_costs = {str(item.get("interventionId")): item for item in unit_cost_payload.get("unitCosts", []) if isinstance(item, dict) and item.get("interventionId")}
    for item in interventions:
        override = unit_costs.get(str(item.get("id")))
        if isinstance(override, dict):
            for key in ("unitCostUsd", "targetQuantity", "measurementUnit"):
                if override.get(key) is not None:
                    item[key] = override[key]
            item["costStatus"] = "seed_public_estimate"
    applicability_payload = read_json(ROOT / "data" / "intervention_applicability.json") or {}
    default_applicability = applicability_payload.get("default", {}) if isinstance(applicability_payload.get("default"), dict) else {}
    overrides = applicability_payload.get("interventions", {}) if isinstance(applicability_payload.get("interventions"), dict) else {}
    for item in interventions:
        override = overrides.get(str(item.get("id")), {})
        item["spatialEvidence"] = {**default_applicability, **(override if isinstance(override, dict) else {})}
    cost_sources = cost_sources_payload.get("sources", []) if isinstance(cost_sources_payload.get("sources"), list) else []
    evidence_context = {
        "available": True,
        "cityId": city_id,
        "mode": "spectral_action_readiness",
        "status": "ready_static_catalog",
        "ruleVersion": "spectral-action-v1",
        "sourceArtifactId": role,
        "sourceChecksum": source_checksum,
        "targetCount": len(rows),
        "eligibleTargetCount": len(rows),
        "componentCount": len({row["component_id"] for row in rows}),
        "targets": rows,
        "limitations": catalog_payload["limitations"],
    }
    if bundled and interventions and cost_sources:
        static_scenario = benchmark_scenario(
            city_id,
            city_id.replace("-", " ").title(),
            120_000,
            interventions,
            cost_sources,
            label="Atlas spatial preview · $120,000",
            planning_mode="benchmark_share",
            evidence_context=evidence_context,
        )
        static_scenario["id"] = f"static-atlas-{city_id}-120000-benchmark-share"
        catalog_payload["defaultScenario"] = static_scenario
    return catalog_payload


def main() -> None:
    catalog = {"schemaVersion": 1, "contractVersion": SCENARIO_SPATIAL_CONTRACT_VERSION, "cities": {}}
    city_catalog = read_json(ROOT / "data" / "city_catalog.json") or {}
    for city in city_catalog.get("cities", []):
        if not isinstance(city, dict) or not isinstance(city.get("id"), str):
            continue
        built = build_city(city["id"], bundled=bool(city.get("bundled")))
        if built:
            catalog["cities"][city["id"]] = built
    errors = validate_scenario_spatial_catalog(catalog)
    if errors:
        raise RuntimeError("Scenario spatial contract failed:\n- " + "\n- ".join(errors))
    output = ROOT / "data" / "scenario_spatial_catalog.json"
    output.write_text(json.dumps(catalog, indent=2) + "\n", encoding="utf-8")
    print(f"built {output} for {len(catalog['cities'])} cities")


if __name__ == "__main__":
    main()
