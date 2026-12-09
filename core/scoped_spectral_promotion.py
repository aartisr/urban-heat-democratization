"""Atomic promotion of a reviewed, component-scoped spectral map surface."""

from __future__ import annotations

from datetime import date
from hashlib import sha256
import json
import os
from pathlib import Path
import tempfile

from .boundary_review_package import canonical_json_bytes
from .scoped_spectral_preflight import validate_scoped_spectral_preflight
from .scoped_spectral_review import validate_scoped_spectral_review
from .cities import normalize_city_key


def _digest(path: Path) -> str:
    return sha256(path.read_bytes()).hexdigest()


def _atomic_bytes(path: Path, data: bytes) -> None:
    descriptor, temporary = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)
    try:
        with os.fdopen(descriptor, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        Path(temporary).unlink(missing_ok=True)


def promote_scoped_spectral(repo_root: Path, city_id: str, *, promoted_by: str, promoted_at: str) -> dict[str, object]:
    root = repo_root.resolve()
    key = normalize_city_key(city_id)
    if not promoted_by.strip():
        raise ValueError("promoted_by must be non-empty.")
    date.fromisoformat(promoted_at)
    review_path = root / "data" / "cities" / key / "metadata" / "scoped_spectral_review.json"
    review_gate = validate_scoped_spectral_review(root, key)
    if review_gate.get("releaseEligible") is not True:
        raise ValueError(f"Scoped spectral review is not release-eligible: {review_gate.get('errors', [])}")
    review = json.loads(review_path.read_text(encoding="utf-8"))
    preflight_path = root / str(review["preflight"])
    preflight_gate = validate_scoped_spectral_preflight(root, key, preflight_path)
    if preflight_gate.get("valid") is not True:
        raise ValueError(f"Scoped spectral preflight is invalid: {preflight_gate.get('errors', [])}")
    preflight = json.loads(preflight_path.read_text(encoding="utf-8"))
    candidate_path = next(Path(item["path"]) for item in preflight["artifacts"] if str(item.get("path", "")).endswith("overlay_candidate_metadata.json"))
    candidate_dir = candidate_path.parent
    city_root = (root / "data" / "cities" / key).resolve()
    if city_root not in (root / candidate_dir).resolve().parents:
        raise ValueError("Spectral candidate must remain inside the city directory.")
    layers = {
        "cheeger": f"{candidate_dir.as_posix()}/cheeger_candidate.geojson",
        "coolingAccess": f"{candidate_dir.as_posix()}/cooling_candidate.geojson",
        "actionReadiness": f"{candidate_dir.as_posix()}/action_readiness_candidate.geojson",
        "fiedlerPartition": f"{candidate_dir.as_posix()}/fiedler_partition_candidate.geojson",
        "observedHeat": f"{candidate_dir.as_posix()}/heatmap_candidate.geojson",
    }
    manifest_path = root / "data" / "cities" / key / "metadata" / "map_layers.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest["reviewOnly"] = True
    manifest["releaseStatus"] = "scoped component-wise spectral review release"
    manifest["layers"] = layers
    manifest["releaseStage"] = "validated_review"
    manifest["lastUpdated"] = f"{promoted_at}T00:00:00Z"
    manifest["contract"] = {
        "studyArea": "registered municipal boundary",
        "analysisScope": "component-wise observed thermal investigation",
        "promotionException": {
            "type": "scoped_componentwise_review",
            "citywide": False,
            "spectralLayersReleased": True,
            "actionReadinessReleased": True,
            "missingCoverageRemainsUnavailable": True,
            "resolutionSensitivityRemainsVisible": True,
            "independentSensorReviewRequired": True,
            "releaseReview": str(review_path.relative_to(root)),
        },
    }
    manifest_bytes = canonical_json_bytes(manifest)
    record = {
        "schemaVersion": 1,
        "cityId": key,
        "status": "promoted_review_only",
        "truthStatus": "reviewed_componentwise_candidates_not_citywide",
        "promotedBy": promoted_by,
        "promotedAt": promoted_at,
        "review": str(review_path.relative_to(root)),
        "reviewSha256": _digest(review_path),
        "preflight": str(preflight_path.relative_to(root)),
        "preflightSha256": _digest(preflight_path),
        "mapManifest": str(manifest_path.relative_to(root)),
        "mapManifestSha256": sha256(manifest_bytes).hexdigest(),
        "candidateMetadata": str(candidate_path),
        "candidateMetadataSha256": _digest(root / candidate_path),
        "layers": layers,
        "outputsPromoted": True,
        "citywide": False,
    }
    promotion_path = root / "data" / "cities" / key / "metadata" / "scoped_spectral_promotion.json"
    originals = {path: path.read_bytes() if path.exists() else None for path in (manifest_path, promotion_path)}
    try:
        _atomic_bytes(manifest_path, manifest_bytes)
        _atomic_bytes(promotion_path, canonical_json_bytes(record))
    except Exception:
        for path, original in originals.items():
            if original is None:
                path.unlink(missing_ok=True)
            else:
                path.write_bytes(original)
        raise
    return {"cityId": key, "status": record["status"], "manifest": str(manifest_path.relative_to(root)), "layers": layers}
