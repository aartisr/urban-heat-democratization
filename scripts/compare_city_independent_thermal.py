#!/usr/bin/env python3
"""Create a checksum-bound, non-promoted independent-sensor comparison."""

from __future__ import annotations

import argparse
import glob
import json
from pathlib import Path

from core.independent_sensor_comparison import compare_independent_sensors


def _expand_metadata_paths(paths: list[Path]) -> list[Path]:
    """Expand quoted CLI globs without weakening core city-scope checks."""
    expanded: list[Path] = []
    for path in paths:
        matches = sorted(Path(item) for item in glob.glob(str(path)))
        expanded.extend(matches or [path])
    return expanded


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--city-id", required=True)
    parser.add_argument("--reference-metadata", action="append", required=True, type=Path)
    parser.add_argument("--independent-metadata", action="append", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    report = compare_independent_sensors(
        Path(__file__).resolve().parents[1],
        args.city_id,
        reference_metadata=_expand_metadata_paths(args.reference_metadata),
        independent_metadata=_expand_metadata_paths(args.independent_metadata),
        output_path=args.output,
    )
    print(json.dumps({
        "cityId": report["cityId"],
        "status": report["status"],
        "comparisonCount": report["comparisonCount"],
        "outputsPromoted": report["outputsPromoted"],
    }, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
