"""Build the bounded browser thermal-display contract for every city.

The server-side map builder is the single authority for raster georeferencing,
boundary masking, sampling, thresholds, and truth metadata.  This script
materializes that same bounded result for the browser so static-first local
development and a clean Vercel deployment do not silently lose the evidence
surface when the API is unavailable or intentionally strips large geometry.
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path
import sys
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DATA_ROOT = ROOT / "data" / "cities"
sys.path.insert(0, str(ROOT))

try:
    from core.city_maps import _load_thermal_surfaces  # noqa: E402
except ModuleNotFoundError as error:
    # Vercel intentionally does not install the scientific raster stack. The
    # release assets are generated in the data/release environment and checked
    # into the browser package; deployment must validate/reuse them rather than
    # trying to recompute rasters in a JavaScript build image.
    if error.name != "numpy":
        raise
    _load_thermal_surfaces = None  # type: ignore[assignment]


def read_json(path: Path) -> dict[str, Any] | None:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return value if isinstance(value, dict) else None


def boundary_for(city_id: str) -> dict[str, Any] | None:
    manifest = read_json(ROOT / "data" / "cities" / city_id / "metadata" / "map_layers.json") or {}
    path = manifest.get("boundary")
    candidates = [
        ROOT / path if isinstance(path, str) else None,
        ROOT / "data" / "cities" / city_id / "boundary" / "municipal_boundary.geojson",
    ]
    for candidate in candidates:
        if candidate and candidate.exists():
            return read_json(candidate)
    return None


def public_path(city_id: str, source_id: str, suffix: str) -> Path:
    return DATA_ROOT / city_id / "thermal" / "display" / f"{source_id}.{suffix}.geojson"


def build_city(city_id: str) -> dict[str, Any]:
    output_dir = DATA_ROOT / city_id / "thermal" / "display"
    existing_manifest = DATA_ROOT / city_id / "metadata" / "thermal_display_manifest.json"
    if _load_thermal_surfaces is None:
        existing = read_json(existing_manifest)
        if existing is None:
            registered = read_json(DATA_ROOT / city_id / "metadata" / "thermal_sources.json") or {}
            active_sources = [
                value for value in registered.values()
                if isinstance(value, dict) and value.get("enabled", True) is not False
            ]
            if active_sources:
                raise RuntimeError(
                    f"{city_id} has registered thermal sources but no release display manifest. "
                    "Run scripts/build_static_thermal_assets.py in the scientific release environment "
                    "and commit data/cities/<city>/metadata/thermal_display_manifest.json plus thermal/display/*.geojson."
                )
            return {"cityId": city_id, "sourceCount": 0, "cellCount": 0, "status": "not-generated-in-build-image"}
        entries = existing.get("sources", []) if isinstance(existing.get("sources"), list) else []
        return {"cityId": city_id, "sourceCount": len(entries), "cellCount": 0, "status": "reused-release-assets"}
    # This is a generated, narrowly scoped directory.  Clearing only it keeps
    # the operation recoverable and prevents stale source files from appearing
    # after a source is disabled or removed from a city's canonical metadata.
    if output_dir.exists():
        shutil.rmtree(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    sources = _load_thermal_surfaces(ROOT, city_id, boundary_for(city_id))
    entries: list[dict[str, Any]] = []
    for source in sources:
        source_id = str(source.get("id") or "source")
        surface = source.get("surfaceGeojson")
        corridor = source.get("corridorGeojson")
        if not isinstance(surface, dict) or not isinstance(corridor, dict):
            continue
        surface_path = public_path(city_id, source_id, "surface")
        corridor_path = public_path(city_id, source_id, "corridor")
        surface_path.write_text(json.dumps(surface, separators=(",", ":")), encoding="utf-8")
        corridor_path.write_text(json.dumps(corridor, separators=(",", ":")), encoding="utf-8")
        metadata = {key: value for key, value in source.items() if key not in {"surfaceGeojson", "corridorGeojson"}}
        metadata["surfacePath"] = f"data/cities/{city_id}/thermal/display/{source_id}.surface.geojson"
        metadata["corridorPath"] = f"data/cities/{city_id}/thermal/display/{source_id}.corridor.geojson"
        entries.append(metadata)

    manifest_path = DATA_ROOT / city_id / "metadata" / "thermal_display_manifest.json"
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(
        json.dumps({"version": 1, "cityId": city_id, "sources": entries}, indent=2) + "\n",
        encoding="utf-8",
    )
    return {"cityId": city_id, "sourceCount": len(entries), "cellCount": sum(
        len(source.get("surfaceGeojson", {}).get("features", [])) for source in sources
    )}


def main() -> int:
    catalog = read_json(ROOT / "data" / "city_catalog.json") or {}
    city_ids = [city.get("id") for city in catalog.get("cities", []) if isinstance(city, dict) and isinstance(city.get("id"), str)]
    results = [build_city(city_id) for city_id in city_ids]
    print(json.dumps({"cities": results}, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
