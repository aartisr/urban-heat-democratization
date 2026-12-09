#!/usr/bin/env python3
"""Create a pending scoped spectral release review dossier."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from core.scoped_spectral_review import build_scoped_spectral_review


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--city-id", required=True)
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    payload = build_scoped_spectral_review(root, args.city_id)
    output = root / "data" / "cities" / payload["cityId"] / "metadata" / "scoped_spectral_review.json"
    if output.exists():
        raise SystemExit(f"Review dossier already exists: {output}")
    output.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"cityId": payload["cityId"], "status": payload["status"], "reviewGates": len(payload["reviewGates"])}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
