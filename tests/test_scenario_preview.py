import asyncio

import httpx
import pytest
from fastapi import HTTPException

import api.main as api_main
from api.access_control import AccessControl
from api.main import _SCENARIO_STORE, _scenario_audit_export, export_preview_scenario_audit, preview_scenario
from core.scenario_audit_contract import validate_scenario_audit_export


def test_preview_is_repeatable_and_does_not_persist_a_scenario():
    original_count = len(_SCENARIO_STORE)
    first = asyncio.run(preview_scenario("boston", 120_000, "benchmark_share"))
    second = asyncio.run(preview_scenario("boston", 120_000, "benchmark_share"))

    assert first.id == second.id
    assert first.budgetUsd == 120_000
    assert first.planningMode == "benchmark_share"
    assert first.allocationSummary is not None
    assert len(_SCENARIO_STORE) == original_count


def test_scenario_audit_export_preserves_decision_lineage():
    payload = _scenario_audit_export({
        "id": "scenario-test",
        "cityId": "boston",
        "planningMode": "evidence_first",
        "budgetUsd": 1000,
        "scenarioEvidence": {"ruleVersion": "spectral-action-v1"},
        "recommendedActions": [{
            "interventionId": "street-trees",
            "name": "Street trees",
            "evidenceMode": "spectral_action_readiness",
            "targetId": "boston:target-1",
            "sourceChecksums": ["abc123"],
            "decisionInfluence": {"summary": "High readiness"},
        }],
    })

    assert payload["exportType"] == "scenario-audit"
    assert payload["decisionInfluence"][0]["targetId"] == "boston:target-1"
    assert payload["decisionInfluence"][0]["sourceChecksums"] == ["abc123"]
    assert validate_scenario_audit_export(payload)["valid"] is True


def test_preview_audit_export_uses_the_same_deterministic_preview_id():
    preview = asyncio.run(preview_scenario("boston", 120_000, "benchmark_share"))
    response = asyncio.run(export_preview_scenario_audit("boston", 120_000, "benchmark_share"))

    assert response.headers["content-disposition"].endswith(f'{preview.id}-audit.json"')
    assert response.body
    assert b'"exportType":"scenario-audit"' in response.body


def test_preview_rejects_unknown_cities():
    with pytest.raises(HTTPException) as error:
        asyncio.run(preview_scenario("missing-city", 120_000, "benchmark_share"))
    assert error.value.status_code == 404


def test_public_generation_supports_labels_without_persisting():
    original_count = len(_SCENARIO_STORE)
    generated = asyncio.run(
        preview_scenario("boston", 250_000, "evidence_first", "Boston starter", "starter")
    )

    assert generated.label == "Boston starter"
    assert generated.id.startswith("preview-")
    assert len(_SCENARIO_STORE) == original_count


def test_serverless_access_guard_keeps_reads_public_and_rejects_writes_cleanly(monkeypatch):
    monkeypatch.setattr(api_main, "_ACCESS_CONTROL", AccessControl(enforce_auth=True, token_map={}))

    async def request():
        transport = httpx.ASGITransport(app=api_main.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            preview = await client.get(
                "/api/v1/scenarios/preview",
                params={
                    "city_id": "boston",
                    "budget_usd": 250_000,
                    "planning_mode": "evidence_first",
                    "label": "Public preview",
                },
            )
            mutation = await client.post(
                "/api/v1/scenarios/what-if",
                json={"cityId": "boston", "budgetUsd": 250_000, "planningMode": "evidence_first"},
            )
            return preview, mutation

    preview, mutation = asyncio.run(request())
    assert preview.status_code == 200
    assert preview.json()["label"] == "Public preview"
    assert mutation.status_code == 401
    assert mutation.json() == {"detail": "Missing or invalid x-api-key"}
