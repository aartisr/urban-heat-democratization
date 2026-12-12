from pathlib import Path

from core.city_strategies import attach_spatial_evidence, validate_intervention_applicability_catalog
from core.scenario_evidence import _catalog_context, resolve_scenario_evidence


ROOT = Path(__file__).resolve().parents[1]


def test_shared_intervention_applicability_contract_is_release_ready():
    report = validate_intervention_applicability_catalog(ROOT)

    assert report["valid"] is True, report["errors"]
    assert report["interventionCount"] > 0


def test_promotion_fixture_rejects_unknown_applicability_override(tmp_path):
    data_dir = tmp_path / "data"
    data_dir.mkdir()
    (data_dir / "intervention_catalog.json").write_text('{"interventions":[{"id":"known-action"}]}', encoding="utf-8")
    (data_dir / "intervention_applicability.json").write_text(
        '{"schemaVersion":1,"default":{"minimumEvidence":"action_readiness","signalWeights":{"action_readiness":1.0},"requiredReviewFlags":[],"outcomeClaims":"none","coveragePolicy":{"best_under_budget":{"minimumPct":0.5,"allowPartial":false},"evidence_first":{"minimumPct":0.5,"allowPartial":false},"benchmark_share":{"minimumPct":1.0,"allowPartial":true},"whole_city_benchmark":{"minimumPct":0.0,"allowPartial":true}}},"interventions":{"unknown-action":{}}}',
        encoding="utf-8",
    )

    report = validate_intervention_applicability_catalog(tmp_path)

    assert report["valid"] is False
    assert any("unknown intervention" in error for error in report["errors"])


def test_bundled_city_resolves_bounded_promoted_targets():
    resolve_scenario_evidence.cache_clear()
    context = resolve_scenario_evidence(str(ROOT), "boston")

    assert context.available is True
    assert context.mode == "spectral_action_readiness"
    assert context.target_count > context.eligible_target_count
    assert context.eligible_target_count <= 256
    assert context.targets[0].city_id == "boston"
    assert context.targets[0].source_checksum


def test_scoped_review_city_exposes_bounded_targets_without_claiming_citywide_release():
    resolve_scenario_evidence.cache_clear()
    context = resolve_scenario_evidence(str(ROOT), "tokyo")

    assert context.available is True
    assert context.status == "ready"
    assert context.evidence_scope == "coverage_constrained_review"
    assert context.truth_status == "coverage_constrained_review"
    assert context.targets
    assert context.eligible_target_count <= 256


def test_deploy_safe_catalog_preserves_bounded_target_lineage():
    context = _catalog_context(ROOT, "chicago")

    assert context is not None
    assert context.available is True
    assert context.status == "ready_catalog_fallback"
    assert context.eligible_target_count == 256
    assert all(target.target_id.startswith("chicago:") for target in context.targets)
    assert all(target.geometry_bounds is not None for target in context.targets)
    assert context.diagnostics


def test_bundled_legacy_city_uses_catalog_and_review_city_uses_scoped_targets():
    resolve_scenario_evidence.cache_clear()
    legacy = resolve_scenario_evidence(str(ROOT), "chicago")
    review = resolve_scenario_evidence(str(ROOT), "tokyo")

    assert legacy.available is True
    assert legacy.status == "ready_catalog_fallback"
    assert legacy.evidence_scope == "coverage_constrained_review"
    assert review.available is True
    assert review.evidence_scope == "coverage_constrained_review"


def test_catalog_default_preview_matches_spatial_target_contract_for_bundled_cities():
    import json

    payload = json.loads((ROOT / "data" / "scenario_spatial_catalog.json").read_text(encoding="utf-8"))
    for city_id, city_payload in payload["cities"].items():
        if city_id in {"london", "tokyo"}:
            assert "defaultScenario" not in city_payload
            continue
        scenario = city_payload["defaultScenario"]
        spatial = [
            action for action in scenario["recommendedActions"]
            if action.get("evidenceMode") == "spectral_action_readiness"
            and action.get("targetId")
            and isinstance(action.get("targetBounds"), list)
        ]
        assert len(spatial) == len(scenario["recommendedActions"]), city_id


def test_spatial_lineage_accepts_serialized_target_context():
    actions = [{"interventionId": "street-trees", "allocationBasis": "ranked", "spatialEvidence": {"minimumEvidence": "action_readiness", "signalWeights": {"action_readiness": 1.0}}}]
    enriched = attach_spatial_evidence(actions, {
        "available": True,
        "cityId": "boston",
        "ruleVersion": "spectral-action-v1",
        "sourceArtifactId": "actionReadiness",
        "sourceChecksum": "abc123",
        "limitations": ["planning proxy"],
        "targets": [{
            "target_id": "boston:target-1",
            "component_id": "source-2",
            "action_readiness_score": 91.5,
        }],
    })

    assert enriched[0]["evidenceMode"] == "spectral_action_readiness"
    assert enriched[0]["targetId"] == "boston:target-1"
    assert enriched[0]["componentId"] == "source-2"
    assert enriched[0]["targetScore"] == 91.5
    assert enriched[0]["sourceChecksums"] == ["abc123"]


def test_spatial_score_changes_ranking_only_budget_distribution():
    actions = [
        {
            "interventionId": "low-ranked-but-spatially-strong",
            "priorityRank": 10,
            "rankingScore": 40.0,
            "costStatus": "ranking_only",
            "allocatedBudgetUsd": 500,
            "allocationBasis": "ranked",
            "spatialEvidence": {"minimumEvidence": "action_readiness", "signalWeights": {"action_readiness": 1.0}},
        },
        {
            "interventionId": "high-ranked-but-spatially-weaker",
            "priorityRank": 1,
            "rankingScore": 100.0,
            "costStatus": "ranking_only",
            "allocatedBudgetUsd": 500,
            "allocationBasis": "ranked",
            "spatialEvidence": {"minimumEvidence": "action_readiness", "signalWeights": {"action_readiness": 1.0}},
        },
    ]
    enriched = attach_spatial_evidence(actions, {
        "available": True,
        "cityId": "boston",
        "ruleVersion": "spectral-action-v1",
        "sourceArtifactId": "actionReadiness",
        "sourceChecksum": "abc123",
        "limitations": [],
        "targets": [
            {"targetId": "target-high", "componentId": "c1", "actionReadinessScore": 100},
            {"targetId": "target-low", "componentId": "c1", "actionReadinessScore": 10},
        ],
    })

    assert enriched[0]["combinedPriorityScore"] > 0
    assert sum(int(item["allocatedBudgetUsd"]) for item in enriched) == 1000
    assert all(item["evidenceMode"] == "spectral_action_readiness" for item in enriched)


def test_selected_target_is_first_class_and_geometry_is_bounded():
    resolve_scenario_evidence.cache_clear()
    context = resolve_scenario_evidence(str(ROOT), "boston")
    target = context.targets[0]
    actions = [{"interventionId": "street-trees", "priorityRank": 1, "rankingScore": 100.0, "costStatus": "ranking_only", "allocatedBudgetUsd": 100, "allocationBasis": "ranked", "spatialEvidence": {"minimumEvidence": "action_readiness", "signalWeights": {"action_readiness": 1.0}}}]
    enriched = attach_spatial_evidence(actions, {
        "available": True,
        "cityId": "boston",
        "selectedTargetId": target.source_feature_id,
        "ruleVersion": "spectral-action-v1",
        "targets": [target.to_dict()],
        "limitations": [],
    })

    assert enriched[0]["targetId"] == target.target_id
    assert enriched[0]["targetBounds"] == (list(target.geometry_bounds) if target.geometry_bounds else None)


def test_target_selection_covers_components_before_repeating_targets():
    actions = [
        {"interventionId": "a", "priorityRank": 1, "rankingScore": 100.0, "costStatus": "ranking_only", "allocatedBudgetUsd": 100, "allocationBasis": "ranked", "spatialEvidence": {"minimumEvidence": "action_readiness", "signalWeights": {"action_readiness": 1.0}}},
        {"interventionId": "b", "priorityRank": 2, "rankingScore": 90.0, "costStatus": "ranking_only", "allocatedBudgetUsd": 100, "allocationBasis": "ranked", "spatialEvidence": {"minimumEvidence": "action_readiness", "signalWeights": {"action_readiness": 1.0}}},
    ]
    enriched = attach_spatial_evidence(actions, {
        "available": True,
        "cityId": "boston",
        "ruleVersion": "spectral-action-v1",
        "targets": [
            {"targetId": "target-a", "componentId": "component-a", "actionReadinessScore": 100},
            {"targetId": "target-b", "componentId": "component-b", "actionReadinessScore": 90},
        ],
        "limitations": [],
    })

    assert {item["componentId"] for item in enriched} == {"component-a", "component-b"}


def test_spatial_targeting_prefers_governed_cheeger_cells_when_available():
    actions = [{
        "interventionId": "street-trees",
        "priorityRank": 1,
        "rankingScore": 100.0,
        "costStatus": "ranking_only",
        "allocatedBudgetUsd": 100,
        "allocationBasis": "ranked",
        "spatialEvidence": {"minimumEvidence": "action_readiness", "signalWeights": {"action_readiness": 1.0}},
    }]
    enriched = attach_spatial_evidence(actions, {
        "available": True,
        "cityId": "boston",
        "ruleVersion": "spectral-action-v1",
        "targets": [
            {"targetId": "readiness-only", "componentId": "component-a", "actionReadinessScore": 100, "cheegerPriority": 0},
            {"targetId": "cheeger-cut", "componentId": "component-a", "actionReadinessScore": 65, "cheegerPriority": 80},
        ],
        "limitations": [],
    })

    assert enriched[0]["targetId"] == "cheeger-cut"
    assert any(signal["label"] == "Cheeger priority" for signal in enriched[0]["decisionInfluence"]["signals"])


def test_invalid_applicability_contract_fails_closed_for_spatial_targeting():
    actions = [{
        "interventionId": "unconfigured-action",
        "priorityRank": 1,
        "rankingScore": 100.0,
        "costStatus": "ranking_only",
        "allocatedBudgetUsd": 100,
        "allocationBasis": "ranked",
        "spatialEvidence": {"signalWeights": {"action_readiness": 1.0}},
    }]
    enriched = attach_spatial_evidence(actions, {
        "available": True,
        "cityId": "boston",
        "targets": [{"targetId": "target-a", "componentId": "component-a", "actionReadinessScore": 100}],
    })

    assert enriched[0]["evidenceMode"] == "evidence_unavailable"
    assert enriched[0]["applicabilityStatus"] == "invalid"
    assert enriched[0].get("targetId") is None
    assert "applicability contract" in enriched[0]["applicabilityReason"]
