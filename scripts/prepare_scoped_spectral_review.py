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
    parser.add_argument("--replace-pending", action="store_true")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    payload = build_scoped_spectral_review(root, args.city_id)
    output = root / "data" / "cities" / payload["cityId"] / "metadata" / "scoped_spectral_review.json"
    if output.exists():
        if not args.replace_pending:
            raise SystemExit(f"Review dossier already exists: {output}")
        existing = json.loads(output.read_text(encoding="utf-8"))
        if existing.get("status") != "review_required" or any(
            gate.get("decision") != "pending"
            for gate in existing.get("reviewGates", [])
            if isinstance(gate, dict)
        ):
            raise SystemExit("Replacement is allowed only for a pending review dossier.")
    output.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"cityId": payload["cityId"], "status": payload["status"], "reviewGates": len(payload["reviewGates"])}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
