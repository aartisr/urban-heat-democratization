#!/usr/bin/env python3
"""Promote an approved scoped spectral review through one atomic transaction."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from core.scoped_spectral_promotion import promote_scoped_spectral


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--city-id", required=True)
    parser.add_argument("--promoted-by", required=True)
    parser.add_argument("--promoted-at", required=True)
    args = parser.parse_args()
    result = promote_scoped_spectral(Path(__file__).resolve().parents[1], args.city_id, promoted_by=args.promoted_by, promoted_at=args.promoted_at)
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
