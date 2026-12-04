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
    if not isinstance(raw_path, str) or not raw_path.startswith("data/"):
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
    bundled_cities = [city for city in catalog.get("cities", []) if city.get("bundled")]

    vercel = json.loads((ROOT / "vercel.json").read_text())
    include_files = str(vercel["functions"]["api/main.py"]["includeFiles"])
    for required in ("data/cities/**/thermal/**/*.npy", "data/cities/**/metadata/thermal_sources.json"):
        if required not in include_files:
            errors.append(f"vercel.json: missing deployment include rule {required}")

    for city in bundled_cities:
        city_id = str(city["id"])
        manifest_path = ROOT / "data" / "cities" / city_id / "metadata" / "map_layers.json"
        if not manifest_path.is_file():
            errors.append(f"{city_id}: missing map_layers.json")
            continue
        manifest = json.loads(manifest_path.read_text())
        require_asset(manifest.get("boundary"), errors, label=f"{city_id} boundary")
        for layer_name, layer_path in (manifest.get("layers") or {}).items():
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
            for field in ("file", "displayFile", "metadataFile"):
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
