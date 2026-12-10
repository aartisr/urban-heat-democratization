# Tokyo onboarding progress

Last updated: 2026-12-10

This is the implementation audit trail for Tokyo. It records completed slices
without implying that a later evidence or release gate has passed.

## Current state

**Upload-first identity and jurisdiction scope registered. Boundary selection
is complete; boundary capture and promotion remain blocked.**

No Tokyo boundary, thermal surface, spectral overlay, cooling-access layer,
Action Readiness grid, or planning scenario is promoted. The repository must
not infer any of these from another city or from a generic Greater Tokyo
outline.

## First-pass slices

| Slice | Status | Evidence |
| --- | --- | --- |
| Canonical catalog identity | Complete | `tokyo` added to `data/city_catalog.json` |
| Alias normalization | Complete | `tokyo-japan` and `tokyo-to` resolve to `tokyo`; ambiguous regional names are not aliases |
| Jurisdiction contract | Complete | Five explicit scope choices are configured through the shared contract |
| Jurisdiction decision | Complete for first scope | Selected `tokyo-metropolis-mainland`; islands and Greater Tokyo remain excluded |
| Safe upload-first API/UI state | Complete | No active boundary or evidence paths; readiness remains upload-first |
| No-fallback city workspace | Complete | Empty Tokyo city package and shared catalog resolution prevent borrowed geometry/evidence |
| Tokyo workspace documentation | Complete | `data/cities/tokyo/README.md` and this progress log |
| Boundary source reconnaissance | Complete | TMG open-data catalog, GSI, and MLIT N03 administrative data were evaluated |
| Boundary source capture | Complete for candidate | MLIT N03 2023 Tokyo archive captured with checksum-bound receipt |
| Mainland boundary candidate | Complete, review-only | 151 mainland administrative features dissolved into a WGS84 MultiPolygon; 6,026 non-mainland/source features excluded |
| Boundary geometry review/promotion | Review package prepared | Candidate is valid and within 1% of independent TMG area check; three accountable reviews remain |
| Thermal acquisition | Blocked by boundary | Requires promoted boundary and source-specific QA plan |
| Spectral/cooling candidates | Blocked by thermal evidence | Requires aligned, scoped Tokyo thermal grid |
| Action Readiness | Blocked by aligned derived inputs | Requires explicit or valid deterministic derivation |
| Full release/deployment parity | Blocked by all evidence gates | Must pass clean-checkout, asset, API, browser, and production checks |

## Validation performed

The first implementation pass is intended to run these checks before the next
slice is started:

```bash
make validate-city-catalog
PYTHONPATH=. .venv/bin/python scripts/validate_city_onboarding.py \
  --city-id tokyo --json
PYTHONPATH=. .venv/bin/python -m pytest -q \
  tests/test_city_catalog_matrix.py tests/test_jurisdiction_selection.py
npm run lint
npm --prefix web test -- --run src/lib/city-readiness.test.ts
```

Expected result: catalog and jurisdiction configuration pass; onboarding is
not ready because no jurisdiction decision or boundary exists. That is the
honest and intended state for this pass.

### First-pass execution record — 2026-12-10

- `validate_city_onboarding.py --city-id tokyo --json`: passed with
  `status=upload_first`, `ready=false`, `catalog=true`, and all local evidence
  capabilities false.
- Tokyo identity/jurisdiction/catalog matrix tests: **47 passed**.
- Tokyo-specific and jurisdiction tests after scope selection: **5 passed**.
- `npm run lint`: **passed**.
- MLIT candidate capture: SHA-256
  `5430e29c82e5fa485a63a2e8979f17f2cb6bf95aa5eb8df8cd85a86248bcde50`.
- Candidate geometry inspection: valid review-only `MultiPolygon`, WGS84 bounds
  `[138.9428676, 35.5012522, 139.9189084, 35.8984240]`, area approximately
  `1,781.69 km²`; no promotion eligibility was inferred.
- Independent TMG area check: `627.51 + 783.95 + 375.86 = 1,787.32 km²`,
  candidate difference `0.315%`, within the declared 1% tolerance. The TMG
  source distinguishes wards, Tama, and islands; it does not by itself approve
  the candidate geometry.
- `make validate-city-catalog`: blocked by a pre-existing malformed Boston
  `boundary_promotion.json` record. This is not caused by Tokyo and is not
  being hidden or rewritten as part of Tokyo onboarding.

The catalog validator blocker must be repaired before Tokyo reaches a release
candidate, because the final acceptance gate is intentionally all-city rather
than Tokyo-only.

The selected scope is recorded at
`data/cities/tokyo/metadata/jurisdiction_decision.json`. Its source CRS and
reuse terms are intentionally provisional until the exact official boundary
dataset is captured; this is a scope decision, not boundary approval.

## Next sequential slice

Record the three accountable reviews (`jurisdiction_scope`, `reuse_terms`,
`geometry_qa`) against the candidate and its immutable source receipt. The
candidate is still not a legally promoted study boundary.

## Release principles

- A stage is complete only when its machine-readable contract passes.
- A candidate is not a release.
- Missing values remain unavailable or carry a precise reason.
- Source and derived checksums must remain bound.
- Mainland/island and disconnected graph components must not be bridged.
- All Tokyo-specific behavior belongs in data and provenance, not shared-code
  city branches.
