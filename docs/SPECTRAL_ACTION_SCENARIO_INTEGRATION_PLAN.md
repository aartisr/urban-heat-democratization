# Spectral-to-Scenario Action Integration Plan

**Status:** Complete for the implemented city-package scope; review-only release gates remain explicit by design
**Date:** 2026-12-11
**Owner:** `aartisr <aartisr@users.noreply.github.com>`  
**Scope:** Connect promoted spectral and Action Readiness evidence to what-if action generation for every city, without turning graph proxies into unsupported intervention or outcome claims.

### Implementation progress

- **Completed:** typed, cached `ScenarioEvidenceContext` and deterministic bounded target resolver in `core/scenario_evidence.py`.
- **Completed:** release-aware fail-closed behavior; bundled Boston uses promoted/derived Action Readiness, while review-only Tokyo and London remain non-promoted.
- **Completed:** per-action target, component, artifact checksum, rule-version, score, and limitation lineage.
- **Completed:** API response contract and scenario UI disclosure for spectral-connected versus generic scenarios.
- **Completed:** data-driven intervention applicability configuration and evidence-aware combined scoring.
- **Completed:** deterministic target selection across the highest-scoring bounded targets and spectral-aware redistribution of ranking-only budget shares.
- **Completed:** stable map-selected target IDs now travel into scenario preview/generation, are validated against the current artifact index, and return bounded target geometry metadata.
- **Completed:** best-effort component coverage now selects one deterministic target per available spectral component before repeating targets, and reports coverage in the scenario evidence summary.
- **Completed:** selected target bounds are drawn as a lightweight outline on the synchronized before/after/difference comparison maps.
- **Completed:** each spectral-backed action now has a compact “Why this decision” explanation with the signals used, budget rule, review flags, and explicit proxy boundary; details are progressively disclosed to avoid cognitive overload.
- **Completed:** the scenario evidence callout now reports whether the configured component-coverage policy was met or only partially met, including the planning-mode threshold.
- **Completed:** generation now validates every intervention applicability contract and withholds spectral targeting when a required contract is invalid or a non-partial coverage policy is not met; the generic action remains visible with an explicit reason.
- **Completed:** city release validation now checks the shared applicability and coverage contract before a spectral package can be released, and durable scenarios expose a lineage-preserving audit JSON export with source artifacts, checksums, target IDs, scores, rules, and limitations.
- **Completed:** stateless previews now use the same deterministic scenario builder and audit serializer, with a direct download path that preserves the preview’s evidence lineage without requiring runtime storage.
- **Completed:** audit exports now pass a versioned schema validator before download, and the onboarding pipeline exposes promotion diagnostics for boundary, thermal, independent-sensor, and scoped spectral gates.
- **Completed:** the Exports page now reports audit-schema health for durable scenarios, and CI fixtures cover wrong versions, missing envelope fields, and incomplete decision lineage.
- **Completed:** the scenario workspace now has a prominent decision-path explainer and an explicit fallback state for generic, withheld, or historical actions without per-action lineage.
- **Completed:** the budget ledger now gives every intervention an accessible information control with hover/focus guidance and tap-to-open calculation and influence details, including honest quantity and remainder math.
- **Completed:** scenario-backed intervention investigation zones now render on the synchronized maps from the same governed action target bounds, with numbered action legend entries and an explicit non-project-site disclosure; actions without valid spatial evidence remain unmapped rather than being given invented locations.
- **Completed:** focused regression tests and frontend type/build validation.
- **Completed:** release-readiness summaries now expose the versioned scenario-audit contract, audit-status responses report contract health, and registered package manifests declare both scenario-audit and scenario-spatial contract versions.
- **Completed:** the shared spatial target contract is enforced at catalog build time, API fallback time, package-test time, and static deployment validation time; browser and canonical catalogs must be identical.
- **Completed:** cross-city regression coverage verifies city-scoped target IDs, bounded geometry, deterministic target counts, Cheeger-target retention, exact/overlap spectral joins, versioned audit exports, and package-manifest declarations.
- **Completed:** deployment validation rejects catalog drift, missing target bounds, duplicate/cross-city IDs, unsupported contract versions, or a city whose governed spectral targets disappeared during packaging.

## 1. Executive decision

The what-if generator should consume a validated, city-scoped evidence context that includes the released Action Readiness surface and its provenance. It should use that context to:

1. determine which spatial targets are eligible for scenario allocation;
2. rank intervention families against explicit evidence signals;
3. allocate budget across eligible targets and intervention types;
4. expose the exact spectral fields and rules that influenced every generated action; and
5. fail closed when the evidence is missing, stale, review-only, incomplete, or outside the requested city scope.

The generator must **not** claim that a Cheeger cut, Fiedler value, cooling-access score, or Action Readiness score is a measured temperature reduction, health benefit, implementation feasibility result, or approved project. Those values are structural and planning signals. They can guide investigation and comparative allocation, but they cannot replace local design, procurement, engineering, public-health, or community review.

## 2. Current state and architectural gap

### Current flow

The current read-only what-if endpoint is:

```text
GET /api/v1/scenarios/preview
  city_id
  budget_usd
  planning_mode
  label / preset_key
        |
        v
api/main.py::_benchmark_scenario
        |
        v
core/city_strategies.py::benchmark_scenario
        |
        +--> global intervention catalog
        +--> global cost-source catalog
        +--> generic priority ranks and budget rules
        +--> city evidence context for release status and limitations
```

The scenario response correctly reports whether a city is bundled, under review, or not releasable. However, the actual `recommendedActions` are generated from the shared intervention catalog and planning mode. They are not spatially joined to the city’s Cheeger, cooling-access, Fiedler, or Action Readiness features.

The map-to-scenario handoff currently carries `sourceLayer`, `focus`, and an optional selected label for user context. That is useful UX context, but it is not an evidence contract and it does not affect allocation.

### Target flow

```text
City package
  -> artifact/release contract
  -> validated ScenarioEvidenceContext
  -> spatial target resolver
  -> evidence-aware action allocator
  -> scenario actions with per-action evidence lineage
  -> UI explanation, map highlights, export, and audit record
```

## 3. Design principles

### 3.1 Evidence before optimization

Optimization may choose among eligible, evidence-backed candidates. It must never manufacture candidates because a city lacks an Action Readiness layer.

### 3.2 City and component scope are mandatory

Every target must carry:

- `cityId`;
- `componentId` or `spectralComponentId` when the source is component-wise;
- source artifact identifier;
- source checksum or immutable version;
- evidence release stage;
- geometry or stable cell identifier; and
- the declared graph and analysis scale.

No scenario may silently combine cells from another city, a review-only artifact, or incompatible graph resolutions.

### 3.3 Structural signals remain structural signals

The system may use spectral fields to form a reproducible planning priority. It must label that priority as a proxy and preserve the underlying fields. It must not rename it to “cooling benefit,” “health risk,” or “recommended project” without separate evidence.

### 3.4 Honest degradation

When a city has no promoted Action Readiness evidence, the generator must choose one of two explicit modes:

- `evidence_unavailable`: return no city-specific spatial actions and explain the missing contract; or
- `generic_benchmark`: allow the existing generic comparative scenario only when the product explicitly asks for a benchmark, clearly labeled as non-spatial and non-city-calibrated.

The current behavior must not imply that a generic action list was derived from spectral math.

### 3.5 Deterministic and replayable

The same city package version, evidence context, budget, planning mode, and rule version must produce the same candidate ordering and allocation. Every response must expose the rule and evidence versions needed to reproduce it.

## 4. Proposed domain contracts

### 4.1 `ScenarioEvidenceContext`

Add a typed backend contract, implemented as a dataclass or validated Pydantic model, rather than passing unstructured dictionaries between API and strategy code.

```json
{
  "schemaVersion": 1,
  "cityId": "boston",
  "releaseStage": "bundled",
  "evidenceScope": "full_study",
  "truthStatus": "promoted_evidence",
  "actionReadiness": {
    "available": true,
    "status": "promoted",
    "artifactId": "boston-action-readiness",
    "artifactPath": "...",
    "checksum": "...",
    "featureCount": 8992,
    "componentCount": 3,
    "scoreField": "street_intervention_signal",
    "scoreSemantics": "derived comparative investigation priority",
    "graphScale": "registered city package scale",
    "limitations": [
      "not a temperature forecast",
      "not an approved project",
      "not a causal intervention effect"
    ]
  },
  "spectral": {
    "cheegerAvailable": true,
    "coolingAccessAvailable": true,
    "fiedlerFieldsAvailable": true,
    "artifactVersion": "..."
  },
  "targets": {
    "source": "action_readiness",
    "stableIdField": "cellId",
    "componentField": "componentId",
    "geometryAvailable": true,
    "targetCount": 8992
  }
}
```

The exact schema should be shared by the release validator, API service, strategy engine, and frontend types. Do not duplicate ad hoc evidence flags in multiple layers.

### 4.2 `ScenarioTarget`

Normalize each eligible spatial candidate into a compact internal record:

```text
ScenarioTarget
  targetId
  cityId
  componentId
  geometryReference / bounded geometry
  actionReadinessScore
  actionReadinessClass
  cheegerPriority
  coolingAccessScore
  fiedlerLeverage
  heatEvidenceReference (optional; never inferred)
  sourceArtifactIds
  sourceChecksums
  sourceTruthStatus
  eligibilityStatus
  exclusionReasons
```

The allocator should work on stable target references and aggregate cells into bounded planning zones. It should not load or return unbounded GeoJSON through the scenario endpoint.

### 4.3 `EvidenceAwareAction`

Extend each generated action with lineage and scope:

```json
{
  "interventionId": "street-trees",
  "targetId": "component-2-zone-014",
  "cityId": "boston",
  "allocatedBudgetUsd": 25000,
  "priorityRank": 2,
  "allocationBasis": "...",
  "evidenceBasis": {
    "mode": "spectral_action_readiness",
    "fields": ["street_intervention_signal", "cooling_access", "fiedler_leverage"],
    "ruleVersion": "spectral-action-v1",
    "sourceArtifactIds": ["..."],
    "sourceChecksums": ["..."],
    "scoreRange": {"min": 0.42, "max": 0.91},
    "componentId": "component-2"
  },
  "truthStatus": "derived_planning_proxy",
  "limitations": [
    "does not prove intervention feasibility",
    "does not predict a measured temperature reduction",
    "requires local review before implementation"
  ]
}
```

For generic benchmark scenarios, use `mode: generic_comparative_benchmark` and omit spatial evidence rather than pretending it exists.

## 5. Evidence-to-action algorithm

### Phase A: Resolve and validate evidence

Create one reusable resolver, for example `core/scenario_evidence.py`, with these responsibilities:

1. resolve the canonical city profile;
2. resolve the active release manifest and artifact paths through the artifact registry;
3. validate the city release contract;
4. require a promoted Action Readiness artifact for spatial mode;
5. validate checksum, schema, CRS, city scope, component fields, and finite numeric scores;
6. reject review-only, candidate, stale, or cross-city artifacts;
7. return a typed `ScenarioEvidenceContext` plus a structured diagnostic report.

This resolver must be the only path used by scenario generation, scenario preview, durable scenario creation, and scenario exports.

### Phase B: Normalize spatial targets

Create a reusable target builder that:

- reads the registered Action Readiness layer;
- preserves component boundaries;
- validates one feature’s city and component identity;
- filters invalid, null, or out-of-range scores;
- creates stable target IDs from artifact version and source feature IDs;
- aggregates cells into bounded zones when the feature count is too large;
- records the aggregation rule and score summary; and
- emits no target when evidence is unavailable.

Aggregation must be deterministic. A target must not be selected merely because it is large, visually prominent, or easy to render.

### Phase C: Map intervention families to evidence signals

Introduce a data-driven intervention applicability contract. Each intervention catalog row should declare which evidence signals it may use and how:

```json
{
  "id": "street-trees",
  "eligibleEvidenceSignals": ["action_readiness", "cooling_access", "heat_exposure"],
  "minimumEvidence": "action_readiness",
  "spatialRule": "high_readiness_low_cooling_access",
  "requiredReviewFlags": ["utilities", "maintenance", "right_of_way"],
  "outcomeClaims": "none"
}
```

This is a policy/data contract, not a city-name conditional. New cities should use the same resolver and catalog schema.

### Phase D: Score candidates transparently

For each intervention-target pair, calculate a bounded planning score using only declared inputs. A proposed first rule is:

```text
candidateScore =
  normalized(actionReadinessScore) * 0.50
  + normalized(coolingAccessNeed) * 0.25
  + normalized(cheegerPriority) * 0.15
  + normalized(heatEvidenceSupport) * 0.10
```

The weights are not scientific truth. They must be versioned configuration, visible in the response, and sensitivity-tested. If one component is absent, the weights must be renormalized and the response must say which fields were unavailable. No zero-filled missing evidence may silently reduce a candidate’s score.

The output should call this a `comparativePlanningScore`, never a predicted cooling or health outcome.

### Phase E: Allocate budget

Keep the existing planning modes, but make them evidence-aware:

- `evidence_first`: fund verified unit-cost actions in the highest eligible evidence zones;
- `best_under_budget`: solve the bounded optimization over eligible action-target candidates;
- `benchmark_share`: allocate proportionally across ranked evidence candidates, clearly marked as comparative;
- `whole_city_benchmark`: retain the existing macro benchmark and do not imply spatial targeting unless a separate spatial scope is present.

The optimizer must enforce:

- budget conservation;
- per-target and per-intervention caps;
- minimum evidence status;
- component coverage rules where declared;
- no duplicate target allocation unless explicitly permitted; and
- no allocation to excluded or review-only targets.

If no candidate satisfies the evidence contract, return an empty spatial action set with a truthful reason instead of falling back silently.

## 6. API and frontend changes

### API

1. Extend `ScenarioRecordResponse` with:
   - `scenarioEvidenceMode`;
   - `evidenceContext`;
   - `evidenceRuleVersion`;
   - `targetSummary`;
   - `limitations`;
   - `diagnostics`.
2. Add an explicit request parameter such as `evidence_mode=auto|spectral_action_readiness|generic_benchmark`.
3. In `auto`, select spectral mode only when the release contract allows it; otherwise return the appropriate generic or unavailable state.
4. Validate all request values and cap budget, feature count, and response size.
5. Keep preview and durable generation on the same service function so they cannot drift.
6. Add a dedicated endpoint for bounded target summaries or zone geometry rather than embedding large GeoJSON in every scenario response.

### Frontend

1. Replace the current map carry-over-only message with an evidence lineage panel.
2. Show the selected layer, artifact version, target zone, score fields, and rule version.
3. Distinguish:
   - “spectral evidence influenced this ranking”;
   - “generic comparative benchmark”; and
   - “spatial evidence unavailable.”
4. Render target highlights on the map using bounded IDs returned by the scenario API.
5. Display missing-field and exclusion reasons instead of empty values or unexplained zeroes.
6. Keep all claims explicitly proxy-labeled in scenario summaries, cards, tooltips, exports, and accessibility text.
7. Do not make a scenario look like a funded or approved project plan.

## 7. Release and onboarding integration

The city onboarding contract should add a scenario-readiness check that is derived from the same manifest used by the map:

```text
scenarioEvidenceReady =
  releaseStage == bundled
  AND actionReadiness is promoted
  AND target schema valid
  AND source checksums valid
  AND intervention applicability contract valid
```

For `validated_review` cities, the system may expose a review-only preview if explicitly requested, but it must never present it as a released city recommendation. For thermal-only or upload-first cities, the scenario UI must explain that spatial action generation is unavailable.

The onboarding checklist should therefore include:

- Action Readiness artifact present;
- Action Readiness artifact promoted;
- target schema and component identity valid;
- intervention evidence mapping valid;
- scenario replay fixture generated;
- preview endpoint verified against the same package;
- map highlight and export verified; and
- honesty/limitations text reviewed.

This makes new-city onboarding plug-and-play: registering a valid city package enables the shared resolver, rather than adding city-specific scenario code.

## 8. Failure handling and resilience

All failure paths must be structured and non-destructive:

- Missing artifact: `evidence_unavailable`, HTTP 200 for preview with an honest explanation where appropriate.
- Invalid artifact: `contract_error`, HTTP 422 for a caller-selected spatial mode; never silently substitute another city.
- Stale checksum: `evidence_stale`, block spatial generation until the package is refreshed.
- Oversized layer: use precomputed bounded summaries; never time out while loading full GeoJSON.
- Partial component coverage: generate only if the contract explicitly allows partial coverage, and include coverage fraction and excluded components.
- Missing intervention applicability: exclude the intervention and explain why.
- Optimizer timeout: return a deterministic fallback ranking only if it is declared in the mode contract; otherwise return a retryable structured error.
- Runtime dependency failure: preserve the baseline/generic path only when the response clearly says spectral evidence was not used.

No exception should produce an apparently complete action list with blank or zero evidence values.

## 9. Performance design

### Offline/precompute

- Validate and normalize Action Readiness features during package build or promotion.
- Precompute bounded zone summaries and per-component score statistics.
- Store compact target indexes keyed by city, artifact version, and rule version.
- Cache immutable evidence contexts by checksum.

### Request path

- Read the compact index, not the full source GeoJSON.
- Use deterministic numeric arrays or typed records for scoring.
- Cap candidate counts before optimization.
- Use bounded exact optimization only for small candidate sets; use a documented deterministic heuristic for larger sets.
- Cache preview results by city, package checksum, budget, planning mode, and rule version.

### Observability

Record request ID, city, evidence mode, artifact checksum, target count, candidate count, selected rule version, duration, and failure category. Do not log raw sensitive geometry or uncontrolled user input.

## 10. Testing and verification plan

### Unit tests

- Evidence context construction for bundled, review-only, thermal-only, and missing-artifact cities.
- Cross-city and cross-component rejection.
- Checksum and schema validation.
- Stable target IDs and deterministic aggregation.
- Score normalization with missing optional fields.
- Budget conservation and cap enforcement.
- No silent generic fallback in explicit spectral mode.
- Per-action evidence lineage completeness.

### Contract tests

- Every city package either produces a valid spatial context or a structured reason it cannot.
- Preview and durable generation produce equivalent records for identical inputs.
- Release capability flags agree with scenario evidence readiness.
- Map layer IDs, scenario target IDs, and export IDs remain consistent.

### Property tests

- Increasing budget never decreases allocated budget coverage for the same candidate set.
- Reordering input features does not change output ordering.
- Removing an evidence field changes the reported provenance and never fabricates a zero-valued substitute.
- A city’s result cannot contain another city’s target or artifact ID.

### End-to-end tests

Test at least one city in each state:

1. bundled with promoted Action Readiness;
2. validated review with candidate Action Readiness;
3. thermal-only;
4. missing or corrupt artifacts; and
5. large multi-component coverage.

Verify the API response, scenario cards, map highlights, accessibility text, exports, and retry behavior.

## 11. Implementation sequence

### Slice 1 — Contract and resolver

- Add typed `ScenarioEvidenceContext`, `ScenarioTarget`, and lineage models.
- Implement the shared evidence resolver against the existing artifact and release contracts.
- Add diagnostics and fail-closed tests.

### Slice 2 — Target index

- Build the deterministic Action Readiness target normalizer and bounded zone index.
- Add package-time validation and generated metadata.
- Add cache/version invalidation by artifact checksum.

### Slice 3 — Evidence-aware allocator

- Add intervention applicability metadata.
- Implement candidate scoring and evidence-aware allocation.
- Preserve existing generic benchmark mode as an explicit mode.
- Add per-action evidence lineage.

### Slice 4 — API unification

- Route preview, create, reset, and export through one scenario service.
- Add evidence mode and context fields to the response.
- Add bounded target-summary endpoint.

### Slice 5 — UI integration

- Add lineage and limitation panels.
- Render scenario target highlights.
- Make map-to-scenario handoff select an actual validated target, not only a text label.
- Add responsive and accessible states for unavailable, review-only, and generated scenarios.

### Slice 6 — Package and deployment hardening

- Add build-time artifact completeness checks.
- Add a pre-deploy scenario smoke test for every registered city.
- Verify serverless packaging includes target indexes and manifests.
- Add runtime alerts for evidence checksum drift, target count changes, and unexpected generic fallback.

### Slice 7 — Promotion and rollout

- Enable for one bundled reference city.
- Compare old and new scenario outputs offline.
- Review score distributions, target coverage, and limitation language.
- Enable for all bundled cities.
- Keep review-only cities on explicit review mode until their release gates pass.

## 12. Acceptance criteria

The work is complete only when all of the following are true:

- A bundled city’s generated spatial actions cite the exact spectral/Action Readiness fields that influenced them.
- A selected map target affects the generated candidate set, not just the displayed label.
- A city without promoted spatial evidence cannot receive a scenario falsely presented as spectrally grounded.
- Generic benchmark scenarios remain available only under an explicit, clearly labeled mode.
- Every action has city, target, component, artifact, checksum, rule, and limitation lineage where spatial evidence is used.
- Preview, durable generation, exports, and UI use the same domain service.
- New city onboarding requires package registration and contract-valid artifacts, not new city-specific scenario code.
- The system remains deterministic, bounded, responsive, and honest about coverage and uncertainty.

### Completion record — 2026-12-11

All implementation acceptance criteria are now enforced by executable contracts and tests. Tokyo and London remain explicitly review-only where their release gates require it; that is an intentional evidence status, not a missing integration path. A city is not upgraded by this integration merely because its candidate geometry exists.

## 13. Explicit non-goals

This integration will not:

- infer causal temperature reductions from spectral graph fields;
- convert a priority score into a procurement recommendation;
- claim citywide coverage from a partial component or candidate artifact;
- replace local engineering, public-health, community, accessibility, or environmental review;
- make action readiness equivalent to implementation readiness; or
- hide missing evidence behind zeroes, generic defaults, or another city’s artifacts.

## 14. Recommended first implementation task

Start with Slice 1. The highest-value first change is the shared resolver and typed evidence context, because it creates one authoritative boundary between released evidence and scenario generation. Until that exists, changing the allocator would risk making the current architecture look connected while still allowing stale, review-only, or cross-city evidence to influence actions.
