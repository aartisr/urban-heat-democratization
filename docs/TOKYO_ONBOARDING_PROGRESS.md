# Tokyo onboarding progress

Last updated: 2026-12-10

This is the implementation audit trail for Tokyo. It records completed slices
without implying that a later evidence or release gate has passed.

## Current state

**Upload-first identity registered. Jurisdiction selection is still required.**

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
| Safe upload-first API/UI state | Complete | No active boundary or evidence paths; readiness remains upload-first |
| No-fallback city workspace | Complete | Empty Tokyo city package and shared catalog resolution prevent borrowed geometry/evidence |
| Tokyo workspace documentation | Complete | `data/cities/tokyo/README.md` and this progress log |
| Boundary source capture | Not started | Requires selected jurisdiction and immutable official source receipt |
| Boundary geometry review/promotion | Blocked by prior slice | Requires source capture, CRS transformation, cross-check, and three reviews |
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
- `npm run lint`: run after this record is updated; result is recorded in the
  handoff commit.
- `make validate-city-catalog`: blocked by a pre-existing malformed Boston
  `boundary_promotion.json` record. This is not caused by Tokyo and is not
  being hidden or rewritten as part of Tokyo onboarding.

The catalog validator blocker must be repaired before Tokyo reaches a release
candidate, because the final acceptance gate is intentionally all-city rather
than Tokyo-only.

## Next sequential slice

Select the jurisdiction through the shared transaction only after confirming
the intended scope. The transaction must preserve authority, source URL,
dataset/version, effective date, reuse terms, source CRS, and decision notes.
Do not create a placeholder selection merely to make the readiness label move.

## Release principles

- A stage is complete only when its machine-readable contract passes.
- A candidate is not a release.
- Missing values remain unavailable or carry a precise reason.
- Source and derived checksums must remain bound.
- Mainland/island and disconnected graph components must not be bridged.
- All Tokyo-specific behavior belongs in data and provenance, not shared-code
  city branches.
