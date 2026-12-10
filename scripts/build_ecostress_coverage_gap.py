#!/usr/bin/env python3
"""Build a checksum-bound GeoJSON map of uncovered ECOSTRESS boundary cells."""

from __future__ import annotations

import argparse
from hashlib import sha256
import json
from pathlib import Path

import numpy as np
from rasterio.features import geometry_mask, shapes
from rasterio.transform import Affine


def _digest(path: Path) -> str:
    return sha256(path.read_bytes()).hexdigest()


def build_gap(
    repo_root: Path,
    city_id: str,
    metadata_paths: list[Path],
    boundary_path: Path,
    output_path: Path,
    report_path: Path,
) -> dict[str, object]:
    root = repo_root.resolve()
    city_root = (root / "data" / "cities" / city_id).resolve()
    boundary_path = boundary_path.resolve()
    output_path = output_path.resolve()
    report_path = report_path.resolve()
    if city_root not in boundary_path.parents:
        raise ValueError("Boundary must remain inside the selected city directory.")
    if city_root not in output_path.parents or city_root not in report_path.parents:
        raise ValueError("Gap outputs must remain inside the selected city directory.")
    if not metadata_paths:
        raise ValueError("At least one ECOSTRESS metadata path is required.")

    payloads: list[tuple[dict[str, object], Path, np.ndarray]] = []
    for metadata_path in metadata_paths:
        path = metadata_path.resolve()
        if city_root not in path.parents or not path.is_file():
            raise ValueError(f"Metadata must exist inside the selected city directory: {path}")
        metadata = json.loads(path.read_text(encoding="utf-8"))
        if metadata.get("cityId") != city_id or metadata.get("sensor") != "ECOSTRESS":
            raise ValueError(f"Metadata is not a matching-city ECOSTRESS candidate: {path}")
        mask_path = (root / str(metadata["validMaskPath"])).resolve()
        if city_root not in mask_path.parents or not mask_path.is_file():
            raise ValueError(f"Valid mask is missing or outside the city directory: {mask_path}")
        mask = np.asarray(np.load(mask_path), dtype=bool)
        if tuple(mask.shape) != tuple(metadata["shape"]):
            raise ValueError(f"Valid mask shape does not match metadata: {path}")
        payloads.append((metadata, path, mask))

    first = payloads[0][0]
    shape = tuple(first["shape"])
    transform = Affine(*first["transform_wgs84"][:6])
    for metadata, _, mask in payloads[1:]:
        if tuple(metadata["shape"]) != shape or metadata["crs"] != first["crs"] or metadata["transform_wgs84"] != first["transform_wgs84"]:
            raise ValueError("All ECOSTRESS candidates must share the same analysis grid for gap mapping.")

    boundary = json.loads(boundary_path.read_text(encoding="utf-8"))
    geometries = [feature["geometry"] for feature in boundary["features"]]
    inside = geometry_mask(geometries, out_shape=shape, transform=transform, invert=True)
    observed = np.logical_or.reduce([mask for _, _, mask in payloads])
    gap = inside & ~observed
    gap_pixels = int(gap.sum())
    boundary_pixels = int(inside.sum())

    features = [
        {
            "type": "Feature",
            "properties": {"cityId": city_id, "layer": "ecostress_uncovered_boundary", "gapMaskValue": int(value)},
            "geometry": geometry,
        }
        for geometry, value in shapes(gap.astype("uint8"), mask=gap, transform=transform)
        if int(value) == 1
    ]
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps({"type": "FeatureCollection", "features": features}, indent=2) + "\n", encoding="utf-8")
    report = {
        "schemaVersion": 1,
        "cityId": city_id,
        "status": "coverage_gap_diagnostic",
        "truthStatus": "uncovered_boundary_mask_not_observation",
        "outputsPromoted": False,
        "boundary": str(boundary_path.relative_to(root)),
        "boundarySha256": _digest(boundary_path),
        "candidateCount": len(payloads),
        "candidates": [
            {
                "metadata": str(path.relative_to(root)),
                "metadataSha256": _digest(path),
                "capturedAt": metadata.get("capturedAt"),
                "coverageFraction": metadata.get("coverageFraction"),
                "validMask": str((root / str(metadata["validMaskPath"])).relative_to(root)),
                "validMaskSha256": _digest((root / str(metadata["validMaskPath"])).resolve()),
            }
            for metadata, path, _ in payloads
        ],
        "analysisGrid": {"shape": list(shape), "crs": first["crs"], "transform_wgs84": list(first["transform_wgs84"])},
        "boundaryPixelCount": boundary_pixels,
        "uncoveredPixelCount": gap_pixels,
        "observedUnionCoverageFraction": float((boundary_pixels - gap_pixels) / boundary_pixels) if boundary_pixels else 0.0,
        "gapFeatureCount": len(features),
        "gapGeojson": str(output_path.relative_to(root)),
        "gapGeojsonSha256": _digest(output_path),
        "interpretation": "Target acquisition toward these uncovered polygons; this is a diagnostic mask, not a heat or priority layer.",
    }
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--city-id", required=True)
    parser.add_argument("--metadata", action="append", required=True, type=Path)
    parser.add_argument("--boundary", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--report", required=True, type=Path)
    args = parser.parse_args()
    report = build_gap(Path(__file__).resolve().parents[1], args.city_id, args.metadata, args.boundary, args.output, args.report)
    print(json.dumps({key: report[key] for key in ("cityId", "candidateCount", "uncoveredPixelCount", "observedUnionCoverageFraction", "gapFeatureCount")}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
