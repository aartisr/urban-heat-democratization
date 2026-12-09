# London onboarding progress

Last updated: **2026-12-09**  
Current release state: **upload-first; boundary review required**  
Current active stage: **Step 1 — identity, scope, source capture, and boundary candidate**

This is the execution ledger for London. The detailed design and data
analysis remain in [`LONDON_ONBOARDING_PLAN.md`](LONDON_ONBOARDING_PLAN.md).
Only checked items have evidence in the repository; a staged candidate is not a
promoted city boundary.

## Step 1 status

| Slice | State | Evidence | Next gate |
| --- | --- | --- | --- |
| Canonical identity | Complete | `london` catalog record, aliases, nullable unknown metrics, `EPSG:27700` source CRS, Greater London envelope | None |
| Generic jurisdiction choices | Complete | Greater London, City of London, and named borough options | Selected scope must remain explicit |
| Jurisdiction transaction | Complete | `data/cities/london/metadata/jurisdiction_decision.json` selects `greater-london` | Accountable scope review remains part of boundary promotion |
| Official source capture | Complete | GLA archive and immutable receipt; archive SHA-256 `6c2c52af...be1fee` | Preserve attribution and source version |
| Browser-ready transformation | Complete | WGS84 GeoJSON derived from the captured `EPSG:27700` source; receipt SHA-256 `7f60c939...0e417` | Independent geometry cross-check |
| Candidate geometry QA | Complete | One polygon; WGS84 bounds `[-0.51037507, 51.28676016, 0.33401556, 51.69187411]`; expected area `1594.697 km²`; candidate report | Three accountable reviews |
| Boundary promotion record | Complete as pending review | `boundary_promotion.json` is contract-valid, `review_required`, three reviews pending, `promotionEligible: false` | Approve jurisdiction, reuse terms, and geometry QA |
| Runtime/catalog integration | Complete | Generic Python/Node catalog path; no London-specific renderer branch | Boundary promotion before boundary capability |

## What is intentionally not enabled

- No canonical London boundary is registered yet.
- London is not bundled and exposes no thermal, spectral, cooling-access, or
  Action Readiness capability.
- No scenario or citywide claim is enabled.
- No data from Boston, Bengaluru, or another city is used as a fallback.

## Verification record

- London boundary promotion validation: **passed**, contract-valid pending
  review; 3 reviews pending, 0 approved, 0 rejected.
- London onboarding contract: **passed**, top-level status `upload_first`.
- London-specific Python tests: **2 passed**.
- Boundary cross-check tests: **3 passed**.
- Lean-runtime smoke test: **passed for all 8 catalog cities** with native
  research dependencies blocked.
- Lean import contract: **passed across 90 API/core modules**.
- Vercel asset validation: **passed for 63 existing runtime references and 6
  bundled cities**.

The broader repository still contains pre-existing stale assertions for older
city release states and legacy manifest shapes. Those are tracked separately;
they are not being weakened to make London pass.

## Step 2 — next sequential slice

1. Obtain or construct an independent ONS/Open Geography boundary comparison
   for Greater London and record its exact release/version and checksum.
2. Complete the three boundary reviews using the existing review-decision
   transaction; do not edit the pending promotion record by hand.
3. Run the promotion validator again. Only an approved record may register
   `boundary/municipal_boundary.geojson` and unlock the boundary workspace.
4. Re-run the all-city deployment and cross-runtime contracts before starting
   thermal acquisition planning.

## Implementation commits

- `e780767` — staged generic Greater London onboarding package
- `91c3b77` — added proactive lean-runtime onboarding smoke tests
- `faf71e5` — kept geospatial research dependencies out of runtime imports
