#!/usr/bin/env python3
"""Build a non-promoted, provenance-preserving Landsat LST composite.

Each input scene is processed with the existing QA contract. Valid Celsius
pixels are combined by median; invalid pixels are never filled from invented
values. The composite is written to a caller-selected directory so registered
city artifacts remain unchanged until review passes.
"""

from __future__ import annotations

import argparse
import json
import tempfile
from pathlib import Path

import numpy as np
import rasterio
from affine import Affine
from rasterio.warp import reproject

from scripts.process_landsat_surface_temperature import process_scene


def build_composite(inventory: Path, scene_ids: list[str], boundary: Path, output_dir: Path, city_id: str) -> dict[str, object]:
    if len(scene_ids) < 2:
        raise ValueError("A composite requires at least two scene IDs.")
    with tempfile.TemporaryDirectory(prefix=f"{city_id}-landsat-scenes-") as temp_name:
        temp_root = Path(temp_name)
        processed = []
        for scene_id in scene_ids:
            scene_dir = temp_root / scene_id.lower()
            processed.append(process_scene(inventory, scene_id, boundary, scene_dir, city_id, sign_assets=True))

        target = processed[0]
        target_shape = tuple(target["shape"])
        target_transform = Affine(*target["transform_wgs84"][:6])
        target_crs = target["crs"]
        aligned = []
        for metadata in processed:
            source = np.load(metadata["arrayPath"])
            if tuple(source.shape) == target_shape and metadata["transform_wgs84"] == target["transform_wgs84"]:
                aligned.append(source)
                continue
            destination = np.full(target_shape, np.nan, dtype="float32")
            reproject(
                source=source.astype("float32"),
                destination=destination,
                src_transform=Affine(*metadata["transform_wgs84"][:6]),
                src_crs=metadata["crs"],
                dst_transform=target_transform,
                dst_crs=target_crs,
                src_nodata=np.nan,
                dst_nodata=np.nan,
                resampling=rasterio.enums.Resampling.nearest,
            )
            aligned.append(destination)

        stack = np.stack(aligned, axis=0)
        valid_count = np.isfinite(stack).sum(axis=0).astype("uint8")
        composite = np.where(valid_count > 0, np.nanmedian(stack, axis=0), np.nan).astype("float32")
        finite = composite[np.isfinite(composite)]
        output_dir.mkdir(parents=True, exist_ok=True)
        stem = f"landsat_summer_{city_id}_median_composite"
        array_path = output_dir / f"{stem}_lst_celsius.npy"
        count_path = output_dir / f"{stem}_valid_scene_count.npy"
        metadata_path = output_dir / f"{stem}_metadata.json"
        np.save(array_path, composite)
        np.save(count_path, valid_count)
        metadata = {
            "cityId": city_id,
            "source": "Landsat Collection 2 Level-2 Surface Temperature multi-scene median composite",
            "provider": "USGS/NASA via Microsoft Planetary Computer public mirror",
            "sceneIds": scene_ids,
            "sceneMetadata": [
                {
                    "sceneId": item["sceneId"],
                    "capturedAt": item["capturedAt"],
                    "sourceCrs": item["sourceCrs"],
                    "qaMaskBitsExcluded": item["qaMaskBitsExcluded"],
                    "coverageFraction": item["coverageFraction"],
                    "bounds_wgs84": item["bounds_wgs84"],
                }
                for item in processed
            ],
            "compositeRule": "per-pixel median of QA-valid Celsius LST values; pixels invalid in every scene remain NaN",
            "crs": target_crs,
            "transform_wgs84": list(target_transform),
            "shape": list(composite.shape),
            "validPixelCount": int(finite.size),
            "totalPixelCount": int(composite.size),
            "coverageFraction": float(finite.size / composite.size),
            "validSceneCountPath": str(count_path),
            "arrayPath": str(array_path),
            "truthStatus": "observed_derived_composite",
            "outputsPromoted": False,
            "limitations": [
                "Land-surface temperature is not near-surface air temperature or personal exposure.",
                "A multi-scene median reduces single-scene gaps but is not a seasonal or citywide exposure estimate.",
                "Scene dates and per-pixel valid-scene counts must remain visible in downstream interpretation.",
            ],
        }
        metadata_path.write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
        return metadata


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--inventory", required=True, type=Path)
    parser.add_argument("--scene-id", action="append", required=True)
    parser.add_argument("--boundary", required=True, type=Path)
    parser.add_argument("--city-id", required=True)
    parser.add_argument("--output-dir", required=True, type=Path)
    args = parser.parse_args()
    metadata = build_composite(args.inventory, args.scene_id, args.boundary, args.output_dir, args.city_id)
    print(json.dumps({k: metadata[k] for k in ("cityId", "sceneIds", "shape", "validPixelCount", "coverageFraction", "outputsPromoted")}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
