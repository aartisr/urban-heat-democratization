"""Validated, city-scoped evidence context for scenario generation.

This module is intentionally independent from the web layer and the scenario
allocator.  It turns a city's released artifact manifest into a small,
deterministic target index.  The allocator can therefore consume the same
contract for every city without reading the full map payload or relying on
city-name conditionals.
"""

from __future__ import annotations

from dataclasses import dataclass, asdict, replace
from functools import lru_cache
import hashlib
import json
from pathlib import Path

from .city_artifact_contract import load_manifest, validate_manifest_artifacts
from .city_release_contract import validate_city_release_state
from .cities import get_city_profile, normalize_city_key


SCENARIO_EVIDENCE_SCHEMA_VERSION = 1
SCENARIO_EVIDENCE_RULE_VERSION = "spectral-action-v1"
MAX_SCENARIO_TARGETS = 256


@dataclass(frozen=True)
class ScenarioTarget:
    target_id: str
    city_id: str
    component_id: str
    action_readiness_score: float
    action_readiness_class: str | None
    cooling_access_score: float | None
    cheeger_priority: float | None
    fiedler_leverage: float | None
    source_artifact_id: str
    source_checksum: str
    truth_status: str
    source_feature_id: str
    geometry_bounds: tuple[float, float, float, float] | None

    def to_dict(self) -> dict[str, object]:
        return asdict(self)


@dataclass(frozen=True)
class ScenarioEvidenceContext:
    schema_version: int
    city_id: str
    release_stage: str
    evidence_scope: str
    truth_status: str
    mode: str
    available: bool
    status: str
    rule_version: str
    source_artifact_id: str | None
    source_checksum: str | None
    score_field: str
    target_count: int
    eligible_target_count: int
    component_count: int
    targets: tuple[ScenarioTarget, ...]
    limitations: tuple[str, ...]
    diagnostics: tuple[str, ...]

    def to_dict(self) -> dict[str, object]:
        payload = asdict(self)
        payload["targets"] = [target.to_dict() for target in self.targets]
        return payload


def _checksum(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _number(properties: dict[str, object], *keys: str) -> float | None:
    for key in keys:
        value = properties.get(key)
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            return float(value)
    return None


def _feature_id(feature: dict[str, object], properties: dict[str, object], index: int) -> str:
    for key in ("cellId", "cell_id", "targetId", "id", "gridId"):
        value = feature.get(key, properties.get(key))
        if isinstance(value, (str, int)) and str(value).strip():
            return str(value).strip()
    return f"feature-{index}"


def _geometry_bounds(geometry: object) -> tuple[float, float, float, float] | None:
    coordinates: list[tuple[float, float]] = []

    def visit(value: object) -> None:
        if isinstance(value, (list, tuple)):
            if len(value) >= 2 and all(isinstance(item, (int, float)) for item in value[:2]):
                coordinates.append((float(value[0]), float(value[1])))
                return
            for child in value:
                visit(child)

    if isinstance(geometry, dict):
        visit(geometry.get("coordinates"))
    if not coordinates:
        return None
    lngs = [point[0] for point in coordinates]
    lats = [point[1] for point in coordinates]
    return (min(lngs), min(lats), max(lngs), max(lats))


def _load_payload(root: Path, relative_path: str) -> tuple[Path | None, dict[str, object] | None, str | None]:
    candidate = (root / relative_path).resolve()
    city_root = (root / "data" / "cities").resolve()
    if not candidate.is_file() or not candidate.is_relative_to(city_root):
        return None, None, "Evidence artifact is missing or outside the city data root."
    try:
        payload = json.loads(candidate.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        return candidate, None, f"Evidence artifact is unreadable: {exc}"
    if not isinstance(payload, dict) or payload.get("type") != "FeatureCollection" or not isinstance(payload.get("features"), list):
        return candidate, None, "Evidence artifact must be a GeoJSON FeatureCollection."
    return candidate, payload, None


def _catalog_context(root: Path, city_id: str) -> ScenarioEvidenceContext | None:
    """Load the compact deploy-safe target catalog when overlays are absent.

    Vercel intentionally excludes large overlay GeoJSON from the Python
    function.  The catalog contains only the bounded target metadata needed
    by scenario allocation (IDs, scores, bounds, and provenance), so request
    time evidence resolution remains deterministic without re-bundling map
    geometry.
    """
    catalog_path = root / "data" / "scenario_spatial_catalog.json"
    try:
        payload = json.loads(catalog_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    city_payload = payload.get("cities", {}).get(city_id) if isinstance(payload, dict) else None
    if not isinstance(city_payload, dict):
        return None
    raw_targets = city_payload.get("targets")
    if not isinstance(raw_targets, list):
        return None
    targets: list[ScenarioTarget] = []
    for raw in raw_targets:
        if not isinstance(raw, dict):
            continue
        bounds = raw.get("geometry_bounds", raw.get("geometryBounds"))
        normalized_bounds = tuple(float(value) for value in bounds) if isinstance(bounds, list) and len(bounds) == 4 and all(isinstance(value, (int, float)) for value in bounds) else None
        target_id = raw.get("target_id", raw.get("targetId"))
        if not isinstance(target_id, str) or normalized_bounds is None:
            continue
        targets.append(ScenarioTarget(
            target_id=target_id,
            city_id=city_id,
            component_id=str(raw.get("component_id", raw.get("componentId", "unscoped"))),
            action_readiness_score=float(raw.get("action_readiness_score", raw.get("actionReadinessScore", 0)) or 0),
            action_readiness_class=str(raw["action_readiness_class"]) if raw.get("action_readiness_class") is not None else None,
            cooling_access_score=float(raw["cooling_access_score"]) if isinstance(raw.get("cooling_access_score"), (int, float)) else None,
            cheeger_priority=float(raw["cheeger_priority"]) if isinstance(raw.get("cheeger_priority"), (int, float)) else None,
            fiedler_leverage=float(raw["fiedler_leverage"]) if isinstance(raw.get("fiedler_leverage"), (int, float)) else None,
            source_artifact_id=str(raw.get("source_artifact_id", raw.get("sourceArtifactId", city_payload.get("sourceArtifactId", "scenario-spatial-catalog")))),
            source_checksum=str(raw.get("source_checksum", raw.get("sourceChecksum", city_payload.get("sourceChecksum", "catalog")))),
            truth_status=str(raw.get("truth_status", raw.get("truthStatus", "derived_planning_proxy"))),
            source_feature_id=str(raw.get("source_feature_id", raw.get("sourceFeatureId", target_id))),
            geometry_bounds=normalized_bounds,
        ))
    if not targets:
        return None
    targets.sort(key=lambda target: (-target.action_readiness_score, target.component_id, target.target_id))
    limitations = tuple(str(item) for item in city_payload.get("limitations", []) if isinstance(item, str)) or (
        "Spatial targets were loaded from the compact deploy-safe catalog; full overlay geometry remains a browser asset.",
        "Action Readiness is a derived comparative investigation priority, not a measured temperature or health outcome.",
    )
    return ScenarioEvidenceContext(
        schema_version=int(city_payload.get("schemaVersion", SCENARIO_EVIDENCE_SCHEMA_VERSION)),
        city_id=city_id,
        release_stage="bundled",
        evidence_scope="full_study",
        truth_status=str(city_payload.get("truthStatus", "promoted_evidence")),
        mode="spectral_action_readiness",
        available=True,
        status="ready_catalog_fallback",
        rule_version=str(city_payload.get("ruleVersion", SCENARIO_EVIDENCE_RULE_VERSION)),
        source_artifact_id=str(city_payload.get("sourceArtifactId", "scenario-spatial-catalog")),
        source_checksum=str(city_payload.get("sourceChecksum", "catalog")),
        score_field="street_intervention_signal",
        target_count=int(city_payload.get("targetCount", len(targets)) or len(targets)),
        eligible_target_count=len(targets),
        component_count=len({target.component_id for target in targets}),
        targets=tuple(targets[:MAX_SCENARIO_TARGETS]),
        limitations=limitations,
        diagnostics=("Full overlay geometry was unavailable to the serverless function; compact spatial target metadata was used.",),
    )


def _derived_action_features(cooling_payload: dict[str, object], *, cheeger_weight: float = 0.0) -> list[dict[str, object]]:
    features = [feature for feature in cooling_payload.get("features", []) if isinstance(feature, dict)]
    temperatures = [
        _number(feature.get("properties", {}) if isinstance(feature.get("properties"), dict) else {}, "temperatureC", "temp_c", "lst")
        for feature in features
    ]
    temperatures = [value for value in temperatures if value is not None]
    if not temperatures:
        return []
    minimum, maximum = min(temperatures), max(temperatures)
    span = maximum - minimum
    cheeger_values = [
        _number(feature.get("properties", {}) if isinstance(feature.get("properties"), dict) else {}, "cheegerPriority", "cheeger_priority", "priority")
        for feature in features
    ]
    cheeger_values = [value for value in cheeger_values if value is not None]
    cheeger_minimum = min(cheeger_values, default=0.0)
    cheeger_span = max(1e-9, max(cheeger_values, default=0.0) - cheeger_minimum)
    bounded_cheeger_weight = max(0.0, min(0.75, float(cheeger_weight)))
    derived: list[dict[str, object]] = []
    for feature in features:
        properties = feature.get("properties")
        if not isinstance(properties, dict):
            continue
        temperature = _number(properties, "temperatureC", "temp_c", "lst")
        access = _number(properties, "coolingAccessScore", "cooling_access_score", "cooling_access")
        if temperature is None or access is None:
            continue
        heat_need = 50.0 if span == 0 else ((temperature - minimum) / span) * 100.0
        base_signal = 0.6 * heat_need + 0.4 * (100.0 - access)
        cheeger_priority = _number(properties, "cheegerPriority", "cheeger_priority", "priority")
        normalized_cheeger = 0.0 if cheeger_priority is None else ((cheeger_priority - cheeger_minimum) / cheeger_span) * 100.0
        signal = ((1.0 - bounded_cheeger_weight) * base_signal) + (bounded_cheeger_weight * normalized_cheeger)
        derived.append({
            **feature,
            "properties": {
                **properties,
                "street_intervention_signal": round(signal, 2),
                "actionReadinessScore": round(signal, 2),
                "derivationMethod": (
                    "0.6 normalized temperature need + 0.4 cooling-access constraint"
                    if bounded_cheeger_weight == 0
                    else "0.3 normalized temperature need + 0.2 cooling-access constraint + 0.5 normalized Cheeger priority"
                ),
                "truthStatus": "observed_derived_candidate",
            },
        })
    return derived


def _empty_context(city_id: str, *, status: str, diagnostics: list[str], release_stage: str = "upload_first", evidence_scope: str = "upload_first", truth_status: str = "unknown") -> ScenarioEvidenceContext:
    return ScenarioEvidenceContext(
        schema_version=SCENARIO_EVIDENCE_SCHEMA_VERSION,
        city_id=city_id,
        release_stage=release_stage,
        evidence_scope=evidence_scope,
        truth_status=truth_status,
        mode="evidence_unavailable",
        available=False,
        status=status,
        rule_version=SCENARIO_EVIDENCE_RULE_VERSION,
        source_artifact_id=None,
        source_checksum=None,
        score_field="street_intervention_signal",
        target_count=0,
        eligible_target_count=0,
        component_count=0,
        targets=(),
        limitations=(
            "Spatial action generation requires a promoted Action Readiness artifact.",
            "No spectral-derived action claim is made when that evidence is unavailable.",
        ),
        diagnostics=tuple(diagnostics),
    )


@lru_cache(maxsize=32)
def resolve_scenario_evidence(repo_root: str, city_id: str) -> ScenarioEvidenceContext:
    """Resolve a bounded, immutable evidence index for one canonical city.

    The cache key includes the repository root and city ID.  Callers should
    clear this cache after promoting or replacing an artifact package.
    """
    root = Path(repo_root).resolve()
    key = normalize_city_key(city_id)
    profile = get_city_profile(key)
    if profile is None:
        return _empty_context(key, status="city_not_found", diagnostics=["Canonical city profile does not exist."])

    release = validate_city_release_state(root, key)
    release_stage = "bundled" if profile.bundled and release.get("mode") == "full_study" else "validated_review" if release.get("mode") == "scoped_review" else str(release.get("mode", "upload_first"))
    evidence_scope = "full_study" if release_stage == "bundled" else "coverage_constrained_review" if release_stage == "validated_review" else "upload_first"
    report = validate_manifest_artifacts(root, key)
    manifest, manifest_errors = load_manifest(root, key)
    diagnostics = [str(item) for item in release.get("errors", [])] + [str(item) for item in manifest_errors] + [str(item) for item in report.get("errors", [])]
    if manifest is None:
        return _empty_context(key, status="manifest_unavailable", diagnostics=diagnostics, release_stage=release_stage, evidence_scope=evidence_scope)
    if release_stage != "bundled":
        # Some already-bundled cities still carry the legacy thermal-only
        # release manifest after their large overlay paths were removed from
        # the serverless bundle.  The compact catalog is the explicit,
        # checksum-bound spatial contract for that migration path.  Use it
        # only for bundled profiles; review-only cities (London/Tokyo) still
        # fail closed until their evidence is promoted.
        if profile.bundled and release.get("mode") == "thermal_only_legacy":
            catalog = _catalog_context(root, key)
            if catalog is not None:
                return replace(
                    catalog,
                    release_stage=release_stage,
                    evidence_scope="coverage_constrained_review",
                    truth_status="coverage_constrained_review",
                    limitations=tuple(catalog.limitations) + (
                        "This city is using a legacy thermal-only release contract; spatial targets are bounded planning candidates and do not upgrade the citywide thermal release.",
                    ),
                )
        return _empty_context(key, status="review_only" if release_stage == "validated_review" else "not_releasable", diagnostics=diagnostics or ["City is not released for spatial scenario recommendations."], release_stage=release_stage, evidence_scope=evidence_scope, truth_status="review_only" if release_stage == "validated_review" else "not_released")
    if release.get("valid") is not True or report.get("valid") is not True:
        return _empty_context(key, status="contract_error", diagnostics=diagnostics or ["City release contract is invalid."], release_stage=release_stage, evidence_scope=evidence_scope)

    role = "actionReadiness" if manifest.layers.get("actionReadiness") else "coolingAccess"
    relative_path = manifest.layers.get(role)
    if not relative_path:
        catalog = _catalog_context(root, key)
        if catalog is not None:
            return catalog
        return _empty_context(key, status="action_readiness_missing", diagnostics=["No Action Readiness or derivable cooling-access layer is registered."], release_stage=release_stage, evidence_scope=evidence_scope)
    path, payload, load_error = _load_payload(root, relative_path)
    if load_error or path is None or payload is None:
        catalog = _catalog_context(root, key)
        if catalog is not None:
            return catalog
        return _empty_context(key, status="artifact_unavailable", diagnostics=[load_error or "Action Readiness artifact is unavailable."], release_stage=release_stage, evidence_scope=evidence_scope)

    cheeger_features: list[dict[str, object]] = []
    cheeger_checksum: str | None = None
    cheeger_relative_path = manifest.layers.get("cheeger")
    if isinstance(cheeger_relative_path, str) and cheeger_relative_path:
        cheeger_path, cheeger_payload, cheeger_error = _load_payload(root, cheeger_relative_path)
        if cheeger_payload is not None and cheeger_path is not None and cheeger_error is None:
            cheeger_features = [feature for feature in cheeger_payload.get("features", []) if isinstance(feature, dict)]
            cheeger_checksum = _checksum(cheeger_path)
        elif cheeger_error:
            diagnostics.append(f"Cheeger evidence was not joined to scenario targets: {cheeger_error}")

    if role == "coolingAccess":
        # Use the dense cooling surface for readiness, but join canonical
        # Cheeger fields wherever IDs match. If the two artifacts use
        # different reduced grids, retain real Cheeger boundary cells as
        # additional candidates rather than silently ignoring the cut.
        cheeger_by_cell = {
            _feature_id(feature, feature.get("properties", {}) if isinstance(feature.get("properties"), dict) else {}, index): feature
            for index, feature in enumerate(cheeger_features)
        }
        enriched_features: list[dict[str, object]] = []
        for index, feature in enumerate(payload.get("features", [])):
            if not isinstance(feature, dict):
                continue
            properties = feature.get("properties") if isinstance(feature.get("properties"), dict) else {}
            feature_id = _feature_id(feature, properties, index)
            cheeger_feature = cheeger_by_cell.get(feature_id)
            if not cheeger_feature:
                enriched_features.append(feature)
                continue
            cheeger_properties = cheeger_feature.get("properties") if isinstance(cheeger_feature.get("properties"), dict) else {}
            joined_properties = dict(properties)
            for field in ("cheegerPriority", "cheeger_priority", "priority", "priority_class", "cheeger_boundary", "isCheegerBoundary", "cheeger_side", "cheeger_fiedler", "fiedler_leverage"):
                if field in cheeger_properties:
                    joined_properties[field] = cheeger_properties[field]
            enriched_features.append({**feature, "properties": joined_properties})
        features = _derived_action_features({"features": enriched_features})
        known_ids = {
            _feature_id(feature, feature.get("properties", {}) if isinstance(feature.get("properties"), dict) else {}, index)
            for index, feature in enumerate(enriched_features)
        }
        independent_cheeger = [
            feature for index, feature in enumerate(cheeger_features)
            if _feature_id(feature, feature.get("properties", {}) if isinstance(feature.get("properties"), dict) else {}, index) not in known_ids
            and isinstance(feature.get("properties"), dict)
            and (_number(feature["properties"], "cheegerPriority", "cheeger_priority", "priority") or 0) > 0
        ]
        if independent_cheeger:
            features.extend(_derived_action_features({"features": independent_cheeger}, cheeger_weight=0.5))
            diagnostics.append("Scenario target catalog includes Cheeger cells from a separate reduced grid.")
        score_field = "street_intervention_signal"
    else:
        features = [feature for feature in payload.get("features", []) if isinstance(feature, dict)]
        score_field = "street_intervention_signal"
    checksum = _checksum(path)
    targets: list[ScenarioTarget] = []
    for index, feature in enumerate(features):
        properties = feature.get("properties")
        if not isinstance(properties, dict):
            continue
        score = _number(properties, score_field, "actionReadinessScore")
        if score is None or not 0 <= score <= 100:
            continue
        component = str(properties.get("componentId") or properties.get("spectralComponentId") or "unscoped")
        source_feature_id = _feature_id(feature, properties, index)
        target_id = f"{key}:{checksum[:12]}:{source_feature_id}"
        targets.append(ScenarioTarget(
            target_id=target_id,
            city_id=key,
            component_id=component,
            action_readiness_score=round(score, 4),
            action_readiness_class=str(properties.get("actionReadinessClass") or properties.get("priority_class") or properties.get("access_class")) if properties.get("actionReadinessClass") or properties.get("priority_class") or properties.get("access_class") else None,
            cooling_access_score=_number(properties, "coolingAccessScore", "cooling_access_score", "cooling_access"),
            cheeger_priority=_number(properties, "cheegerPriority", "cheeger_priority", "priority"),
            fiedler_leverage=_number(properties, "fiedlerLeverage", "fiedler_leverage"),
            source_artifact_id=role,
            source_checksum=checksum,
            truth_status=str(properties.get("truthStatus") or "derived_planning_proxy"),
            source_feature_id=source_feature_id,
            geometry_bounds=_geometry_bounds(feature.get("geometry")),
        ))
    targets.sort(key=lambda target: (-target.action_readiness_score, target.component_id, target.target_id))
    if cheeger_features:
        # Reserve part of the bounded catalog for the strongest Cheeger
        # boundary cells. This keeps request-time performance bounded without
        # allowing a dense, differently reduced cooling grid to hide the cut.
        action_quota = max(1, int(MAX_SCENARIO_TARGETS * 0.75))
        cheeger_shortlist = sorted(
            (target for target in targets if (target.cheeger_priority or 0) > 0),
            key=lambda target: (-(target.cheeger_priority or 0), -target.action_readiness_score, target.target_id),
        )[: MAX_SCENARIO_TARGETS - action_quota]
        selected: dict[str, ScenarioTarget] = {target.target_id: target for target in targets[:action_quota]}
        selected.update({target.target_id: target for target in cheeger_shortlist})
        bounded_targets = tuple(sorted(selected.values(), key=lambda target: (-target.action_readiness_score, target.component_id, target.target_id))[:MAX_SCENARIO_TARGETS])
    else:
        bounded_targets = tuple(targets[:MAX_SCENARIO_TARGETS])
    components = {target.component_id for target in targets}
    if not bounded_targets:
        return _empty_context(key, status="no_valid_targets", diagnostics=["Action Readiness artifact contains no finite scores in [0, 100]."], release_stage=release_stage, evidence_scope=evidence_scope)
    release_limitations = [
        "Action Readiness is a derived comparative investigation priority, not a measured temperature or health outcome.",
        "Spatial targets require local feasibility, engineering, procurement, and community review.",
    ]
    if cheeger_features:
        release_limitations.append("Cheeger bottleneck fields are joined by canonical cell ID; where grids differ, the bounded catalog reserves targets from the strongest Cheeger cells.")
    release_limitations.append(f"The scenario uses the top {len(bounded_targets)} deterministic targets from {len(targets)} valid cells for bounded request-time performance.")
    return ScenarioEvidenceContext(
        schema_version=SCENARIO_EVIDENCE_SCHEMA_VERSION,
        city_id=key,
        release_stage=release_stage,
        evidence_scope=evidence_scope,
        truth_status="promoted_evidence",
        mode="spectral_action_readiness",
        available=True,
        status="ready",
        rule_version=SCENARIO_EVIDENCE_RULE_VERSION,
        source_artifact_id=role,
        source_checksum=checksum,
        score_field=score_field,
        target_count=len(targets),
        eligible_target_count=len(bounded_targets),
        component_count=len(components),
        targets=bounded_targets,
        limitations=tuple(release_limitations),
        diagnostics=tuple(diagnostics),
    )

