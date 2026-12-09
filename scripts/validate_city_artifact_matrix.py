#!/usr/bin/env python3
"""Validate every catalog city's registered artifact matrix."""

from __future__ import annotations

import json
from pathlib import Path

from core.city_artifact_contract import validate_manifest_artifacts
from core.cities import list_city_profiles


def main() -> int:
    root = Path(__file__).resolve().parents[1]
    reports = [
        validate_manifest_artifacts(root, profile.key)
        for profile in list_city_profiles()
        if (root / "data" / "cities" / profile.key).is_dir()
    ]
    errors = [f"{item['cityId']}: {error}" for item in reports for error in item.get("errors", [])]
    print(json.dumps({"valid": not errors, "cityCount": len(reports), "reports": reports, "errors": errors}, indent=2))
    return 0 if not errors else 1


if __name__ == "__main__":
    raise SystemExit(main())
