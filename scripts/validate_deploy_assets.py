"""Fail the release if registered runtime assets cannot reach deployment."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def tracked(relative_path: str) -> bool:
    result = subprocess.run(
        ["git", "ls-files", "--error-unmatch", relative_path],
        cwd=ROOT,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=False,
    )
    return result.returncode == 0


def require_asset(raw_path: object, errors: list[str], *, label: str) -> None:
    if not isinstance(raw_path, str) or not (raw_path.startswith("data/") or raw_path.startswith("docs/")):
        errors.append(f"{label}: invalid repository-relative path {raw_path!r}")
        return
    path = ROOT / raw_path
    if not path.exists():
        errors.append(f"{label}: missing file {raw_path}")
        return
    if path.is_file() and not tracked(raw_path):
        errors.append(f"{label}: file is not tracked and will be absent from deployment: {raw_path}")


def main() -> int:
    errors: list[str] = []
    catalog = json.loads((ROOT / "data/city_catalog.json").read_text())
    require_asset("data/scenario_spatial_catalog.json", errors, label="scenario spatial catalog")
    cities = [city for city in catalog.get("cities", []) if isinstance(city, dict)]
    bundled_cities = [city for city in cities if city.get("bundled")]

    # Catalog boundary candidates are the shared registration point for both
    # bundled and upload-first cities. If a candidate exists locally, enforce
    # that it is deployable; missing candidates remain valid for upload-first
    # cities that have not supplied a boundary yet.
    for city in cities:
        city_id = str(city.get("id", "unknown"))
        for candidate in city.get("boundaryCandidates", []) or []:
            candidate_path = ROOT / candidate if isinstance(candidate, str) else None
            if candidate_path is not None and candidate_path.exists():
                require_asset(candidate, errors, label=f"{city_id} catalog boundary")

    # Any artifact explicitly registered in the shared catalog is part of the
    # runtime contract, even when the city is still upload-first. Validate
    # existing registrations here so ignored/untracked candidate metadata
    # cannot silently disappear from deployment.
    artifact_catalog = json.loads((ROOT / "data/artifact_catalog.json").read_text())
    for city_id, artifacts in (artifact_catalog.get("cities") or {}).items():
        for artifact in artifacts or []:
            if isinstance(artifact, dict) and "relativePath" in artifact:
                require_asset(artifact["relativePath"], errors, label=f"{city_id} artifact {artifact.get('id', 'unknown')}")

    vercel = json.loads((ROOT / "vercel.json").read_text())
    # Vercel must execute the exact same production build contract used by
    # local release verification. A different command/output root is a drift
    # vector even when the application source is identical.
    if vercel.get("framework") != "vite":
        errors.append("vercel.json: framework must remain vite for the shared web build")
    if vercel.get("installCommand") != "npm ci --prefix web":
        errors.append("vercel.json: installCommand must match the repository web dependency contract")
    if vercel.get("buildCommand") != "npm run build --prefix web":
        errors.append("vercel.json: buildCommand must match the local production build")
    if vercel.get("outputDirectory") != "web/dist":
        errors.append("vercel.json: outputDirectory must be web/dist")
    include_config = vercel["functions"]["api/main.py"]["includeFiles"]
    exclude_config = vercel["functions"]["api/main.py"]["excludeFiles"]
    include_files = "\n".join(include_config) if isinstance(include_config, list) else str(include_config)
    exclude_files = "\n".join(exclude_config) if isinstance(exclude_config, list) else str(exclude_config)
    if len(include_files) > 256:
        errors.append(f"vercel.json: api/main.py includeFiles is {len(include_files)} characters; Vercel allows at most 256")
    if len(exclude_files) > 256:
        errors.append(f"vercel.json: api/main.py excludeFiles is {len(exclude_files)} characters; Vercel allows at most 256")
    for required in ("data/*.json", "data/scenario_spatial_catalog.json", "boundary", "metadata", "docs/**/*.md"):
        if required not in include_files:
            errors.append(f"vercel.json: missing deployment include coverage token {required}")
    for required in ("data/cities/**/thermal/**", "data/cities/**/overlays/**"):
        if required not in exclude_files:
            errors.append(f"vercel.json: missing large-data exclusion token {required}")

    # Large map overlays are staged into the static Vite output by
    # web/scripts/prepare-pwa.mjs. Keeping them out of the Python function is
    # required for Vercel's Lambda size limit and preserves the same URLs used
    # by local and deployed map rendering.
    if "data/**" in include_files:
        errors.append("vercel.json: recursive data inclusion would inflate the Lambda bundle")

    staging_script = (ROOT / "web" / "scripts" / "prepare-pwa.mjs").read_text()
    if "stageCityOverlayAssets" not in staging_script or '"public", "city-data"' not in staging_script:
        errors.append("web/scripts/prepare-pwa.mjs: static city-data staging contract is missing")

    for city in bundled_cities:
        city_id = str(city["id"])
        manifest_path = ROOT / "data" / "cities" / city_id / "metadata" / "map_layers.json"
        if not manifest_path.is_file():
            errors.append(f"{city_id}: missing map_layers.json")
            continue
        manifest = json.loads(manifest_path.read_text())
        require_asset(manifest.get("boundary"), errors, label=f"{city_id} boundary")
        layers = manifest.get("layers") or {}
        if isinstance(layers, dict):
            layer_items = layers.items()
        elif isinstance(layers, list):
            layer_items = ((str(index), layer) for index, layer in enumerate(layers))
        else:
            errors.append(f"{city_id}: layers must be an object or list")
            layer_items = ()
        for layer_name, layer in layer_items:
            layer_path = layer if isinstance(layer, str) else layer.get("path") if isinstance(layer, dict) else None
            # Legacy manifests may retain display-only relative paths. The
            # deployable contract is the explicit repository-relative data/*
            # paths; those are the paths consumed by the current runtimes.
            if isinstance(layer_path, str) and layer_path.startswith("data/"):
                require_asset(layer_path, errors, label=f"{city_id} layer {layer_name}")

        thermal_path = ROOT / "data" / "cities" / city_id / "metadata" / "thermal_sources.json"
        if not thermal_path.is_file():
            errors.append(f"{city_id}: missing thermal_sources.json")
            continue
        thermal = json.loads(thermal_path.read_text())
        for source_id, source in thermal.items():
            if not isinstance(source, dict):
                errors.append(f"{city_id} thermal source {source_id}: invalid metadata")
                continue
            for field in ("file", "displayFile", "metadataFile", "validSceneCountFile", "inventoryFile", "coverageReport"):
                if field in source:
                    require_asset(source[field], errors, label=f"{city_id} thermal {source_id} {field}")

    if errors:
        print("Deployment asset validation failed:")
        print("\n".join(f"- {error}" for error in errors))
        return 1
    print(f"Deployment asset validation passed for {len(bundled_cities)} bundled cities.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
