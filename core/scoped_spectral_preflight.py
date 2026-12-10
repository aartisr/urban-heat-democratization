"""Fail-closed handoff from evidence review to scoped spectral release review."""

from __future__ import annotations

from hashlib import sha256
import json
from pathlib import Path
from functools import lru_cache
import threading
from typing import Any

from .cities import normalize_city_key, resolve_boundary_path
from .componentwise_overlay_validation import validate_candidates
from .independent_sensor_review import validate_independent_sensor_review
from .independent_sensor_review_packet import validate_review_packet


def _sha(path: Path) -> str:
    return sha256(path.read_bytes()).hexdigest()


_FAST_VALIDATION_LOCK = threading.Lock()


def _artifact_fingerprint(path: Path) -> tuple[str, int, int]:
    try:
        stat = path.stat()
    except OSError:
        return (str(path), 0, 0)
    return (str(path), stat.st_mtime_ns, stat.st_size)


@lru_cache(maxsize=64)
def _cached_fast_validation(
    report_path: str,
    report_fingerprint: tuple[str, int, int],
    artifact_fingerprints: tuple[tuple[str, int, int], ...],
    repo_root: str,
    city_id: str,
) -> dict[str, Any]:
    """Validate the checksum-bound handoff without reparsing large GeoJSON.

    API requests need a bounded contract check. Full geometry validation remains
    available through the explicit CLI deep-validation path below. Fingerprints
    are part of the cache key so edits invalidate the runtime result.
    """
    del report_fingerprint, artifact_fingerprints
    root = Path(repo_root)
    path = Path(report_path)
    errors: list[str] = []
    try:
        actual = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        return {"cityId": city_id, "valid": False, "errors": [str(exc)]}
    if actual.get("cityId") != city_id:
        errors.append("Scoped spectral preflight cityId does not match the requested city.")
    if actual.get("schemaVersion") != 1:
        errors.append("Scoped spectral preflight schemaVersion must be 1.")
    if actual.get("truthStatus") != "scoped_spectral_preflight_not_released_evidence":
        errors.append("Scoped spectral preflight truthStatus is invalid.")
    if actual.get("outputsPromoted") is not False or actual.get("releaseEligible") is not False:
        errors.append("Scoped spectral preflight must remain non-promoted and release-ineligible.")
    if actual.get("status") not in {"blocked_preconditions", "ready_for_scoped_release_review", "invalid"}:
        errors.append("Scoped spectral preflight status is invalid.")
    city_root = (root / "data" / "cities" / city_id).resolve()
    artifacts = actual.get("artifacts") if isinstance(actual.get("artifacts"), list) else []
    if not artifacts:
        errors.append("Scoped spectral preflight must declare checksum-bound artifacts.")
    for item in artifacts:
        if not isinstance(item, dict) or not isinstance(item.get("path"), str) or not isinstance(item.get("sha256"), str):
            errors.append("Every preflight artifact must declare path and sha256.")
            continue
        candidate = (root / item["path"]).resolve()
        if not candidate.is_file() or city_root not in candidate.parents:
            errors.append(f"Preflight artifact is missing or outside the city root: {item['path']}")
            continue
        if _sha(candidate) != item["sha256"]:
            errors.append(f"Preflight artifact checksum drifted: {item['path']}")
    return {
        "cityId": city_id,
        "valid": not errors,
        "status": actual.get("status"),
        "blockers": actual.get("blockers", []),
        "errors": errors,
    }


def _city_file(root: Path, city_root: Path, value: Path) -> Path:
    path = value.resolve() if value.is_absolute() else (root / value).resolve()
    if not path.is_file() or city_root not in path.parents:
        raise ValueError(f"Evidence path must be a file inside {city_root}: {value}")
    return path


def build_scoped_spectral_preflight(
    repo_root: Path,
    city_id: str,
    *,
    candidate_metadata: Path,
    sensitivity_report: Path,
    persistence_report: Path,
) -> dict[str, Any]:
    root = repo_root.resolve()
    key = normalize_city_key(city_id)
    city_root = (root / "data" / "cities" / key).resolve()
    candidate_path = _city_file(root, city_root, candidate_metadata)
    sensitivity_path = _city_file(root, city_root, sensitivity_report)
    persistence_path = _city_file(root, city_root, persistence_report)
    if candidate_path.name != "overlay_candidate_metadata.json":
        raise ValueError("Candidate metadata must be the canonical overlay_candidate_metadata.json file.")
    boundary = resolve_boundary_path(key, repo_root=root)
    if boundary is None:
        raise ValueError("A registered city boundary is required.")

    overlay_validation = validate_candidates(key, candidate_path.parent, boundary)
    sensitivity = json.loads(sensitivity_path.read_text(encoding="utf-8"))
    persistence = json.loads(persistence_path.read_text(encoding="utf-8"))
    review = validate_independent_sensor_review(root, key)
    packet = validate_review_packet(root, key)
    errors: list[str] = []
    blockers: list[dict[str, str]] = []
    if overlay_validation.get("valid") is not True:
        errors.extend(str(item) for item in overlay_validation.get("errors", []))
    if sensitivity.get("cityId") != key or sensitivity.get("outputsPromoted") is not False:
        errors.append("Sensitivity evidence must belong to the city and remain non-promoted.")
    if sensitivity.get("status") not in {
        "scale_sensitive_review_required",
        "metric_range_stable_partition_review_required",
    }:
        errors.append("Sensitivity report must preserve an explicit scale-review state.")
    if persistence.get("cityId") != key or persistence.get("outputsPromoted") is not False:
        errors.append("Persistence evidence must belong to the city and remain non-promoted.")
    if persistence.get("status") != "geometry_persistence_passed_pending_independent_review":
        errors.append("Geometry persistence has not passed its non-promoting contract.")
    if review.get("valid") is not True:
        errors.extend(str(item) for item in review.get("errors", []))
    if packet.get("valid") is not True:
        errors.extend(str(item) for item in packet.get("errors", []))
    if review.get("reviewComplete") is not True:
        blockers.append({
            "id": "independent_sensor_review",
            "detail": "Complete the three accountable independent-sensor decisions against the checksum-current packet.",
        })
    blockers.extend([
        {
            "id": "scale_sensitivity_interpretation",
            "detail": "A technical reviewer must accept or reject the observed resolution sensitivity without converting component metrics into citywide claims.",
        },
        {
            "id": "scoped_spectral_release_review",
            "detail": "A separate explicit review must approve the candidate layer scope, labels, limitations, and rollback boundary before publication.",
        },
    ])

    candidate = json.loads(candidate_path.read_text(encoding="utf-8"))
    linked_paths = [candidate_path, sensitivity_path, persistence_path, boundary]
    for relative in candidate.get("overlayFiles", {}).values():
        if isinstance(relative, str):
            linked_paths.append(_city_file(root, city_root, Path(relative)))
    action_path = candidate_path.parent / "action_readiness_candidate.geojson"
    linked_paths.append(_city_file(root, city_root, action_path))
    artifacts = [
        {"path": str(path.relative_to(root)), "sha256": _sha(path)}
        for path in sorted(set(linked_paths))
    ]
    status = "invalid" if errors else "blocked_preconditions" if blockers else "ready_for_scoped_release_review"
    return {
        "schemaVersion": 1,
        "cityId": key,
        "status": status,
        "truthStatus": "scoped_spectral_preflight_not_released_evidence",
        "machineChecks": {
            "overlayCandidatesValid": overlay_validation.get("valid") is True,
            "geometryPersistencePassed": persistence.get("status") == "geometry_persistence_passed_pending_independent_review",
            "scaleSensitivityPreservedForReview": sensitivity.get("status") in {
                "scale_sensitive_review_required",
                "metric_range_stable_partition_review_required",
            },
            "independentReviewPacketCurrent": packet.get("valid") is True,
        },
        "featureCounts": overlay_validation.get("featureCounts", {}),
        "artifacts": artifacts,
        "blockers": blockers,
        "errors": errors,
        "outputsPromoted": False,
        "releaseEligible": False,
        "nextStep": "Resolve blockers in order, then create a separate scoped spectral release review; never edit the active map manifest from this preflight.",
    }


def validate_scoped_spectral_preflight(
    repo_root: Path, city_id: str, report_path: Path, *, deep: bool = False,
) -> dict[str, Any]:
    root = repo_root.resolve()
    key = normalize_city_key(city_id)
    path = report_path.resolve() if report_path.is_absolute() else (root / report_path).resolve()
    if not deep:
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
            artifact_fingerprints = tuple(
                _artifact_fingerprint((root / item["path"]).resolve())
                for item in raw.get("artifacts", [])
                if isinstance(item, dict) and isinstance(item.get("path"), str)
            )
        except (OSError, ValueError, TypeError, json.JSONDecodeError) as exc:
            return {"cityId": key, "valid": False, "errors": [str(exc)]}
        with _FAST_VALIDATION_LOCK:
            return _cached_fast_validation(
                str(path), _artifact_fingerprint(path), artifact_fingerprints,
                str(root), key,
            )
    try:
        actual = json.loads(path.read_text(encoding="utf-8"))
        artifacts = actual.get("artifacts", [])
        candidate = next(item["path"] for item in artifacts if str(item.get("path", "")).endswith("overlay_candidate_metadata.json"))
        sensitivity = next(item["path"] for item in artifacts if str(item.get("path", "")).endswith("componentwise_graph_sensitivity.json"))
        persistence = next(item["path"] for item in artifacts if str(item.get("path", "")).endswith("componentwise_partition_persistence.json"))
        expected = build_scoped_spectral_preflight(
            root, key,
            candidate_metadata=Path(candidate),
            sensitivity_report=Path(sensitivity),
            persistence_report=Path(persistence),
        )
    except (OSError, ValueError, KeyError, StopIteration, TypeError, json.JSONDecodeError) as exc:
        return {"cityId": key, "valid": False, "errors": [str(exc)]}
    errors = [] if actual == expected else ["Scoped spectral preflight has drifted from current evidence."]
    return {"cityId": key, "valid": not errors, "status": actual.get("status"), "blockers": actual.get("blockers", []), "errors": errors}
