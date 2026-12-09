#!/usr/bin/env python3
"""Approve one checksum-bound, non-promoted thermal scene for processing."""

from __future__ import annotations

import argparse
from hashlib import sha256
import json
from pathlib import Path

from core.boundary_review_package import canonical_json_bytes
from core.cities import normalize_city_key
from core.thermal_acquisition_plan import validate_thermal_acquisition_plan


def approve(repo_root: Path, city_id: str, *, reviewer: str, reviewed_at: str, evidence: str) -> dict[str, object]:
    key = normalize_city_key(city_id)
    plan_path = repo_root / "data" / "cities" / key / "metadata" / "thermal_acquisition_plan.json"
    plan = json.loads(plan_path.read_text(encoding="utf-8"))
    if plan.get("status") != "inventory_ready":
        raise ValueError("Thermal plan must be inventory_ready before processing approval.")
    inventory = plan.get("sceneInventory")
    if not isinstance(inventory, dict):
        raise ValueError("Thermal plan must reference a registered scene inventory.")
    qa_path = repo_root / "data" / "cities" / key / "thermal" / "qa" / "landsat_boundary_qa.json"
    qa = json.loads(qa_path.read_text(encoding="utf-8"))
    ranked = [item for item in qa.get("scenes", []) if isinstance(item, dict) and item.get("qaRank") == 1]
    if len(ranked) != 1 or not ranked[0].get("sceneId") or float(ranked[0].get("validFractionWithinBoundary", 0)) <= 0:
        raise ValueError("QA report must contain exactly one positive top-ranked scene.")
    selected = ranked[0]
    plan["status"] = "processing_approved"
    plan["sceneQa"] = {
        "path": qa_path.relative_to(repo_root).as_posix(),
        "sha256": sha256(qa_path.read_bytes()).hexdigest(),
    }
    plan["processingReview"] = {
        "decision": "approved",
        "reviewer": reviewer,
        "reviewedAt": reviewed_at,
        "evidence": evidence,
        "selectedSceneId": selected["sceneId"],
        "sceneQaSha256": plan["sceneQa"]["sha256"],
    }
    plan_path.write_bytes(canonical_json_bytes(plan))
    result = validate_thermal_acquisition_plan(repo_root, key)
    if result.get("contractValid") is not True or result.get("status") != "processing_approved":
        raise RuntimeError(f"Processing approval failed validation: {result.get('errors', [])}")
    return result


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--city-id", required=True)
    parser.add_argument("--reviewer", required=True)
    parser.add_argument("--reviewed-at", required=True)
    parser.add_argument("--evidence", required=True)
    args = parser.parse_args()
    result = approve(Path(__file__).resolve().parents[1], args.city_id, reviewer=args.reviewer, reviewed_at=args.reviewed_at, evidence=args.evidence)
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
