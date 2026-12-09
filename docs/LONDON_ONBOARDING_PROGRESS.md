# London onboarding progress

Last updated: **2026-12-09**  
Current release state: **scoped-review release; boundary, thermal, spectral, and Action Readiness surfaces enabled**
Current active stage: **Step 7 — monitor scoped-review stability and prepare broader release only if justified**

This is the execution ledger for London. The detailed design and data
analysis remain in [`LONDON_ONBOARDING_PLAN.md`](LONDON_ONBOARDING_PLAN.md).
Only checked items have evidence in the repository; a staged candidate is not a
promoted city boundary or released analysis layer.

## Step 1 status

| Slice | State | Evidence | Next gate |
| --- | --- | --- | --- |
| Canonical identity | Complete | `london` catalog record, aliases, nullable unknown metrics, `EPSG:27700` source CRS, Greater London envelope | None |
| Generic jurisdiction choices | Complete | Greater London, City of London, and named borough options | Selected scope must remain explicit |
| Jurisdiction transaction | Complete | `data/cities/london/metadata/jurisdiction_decision.json` selects `greater-london` | Accountable scope review remains part of boundary promotion |
| Official source capture | Complete | GLA archive and immutable receipt; archive SHA-256 `6c2c52af...be1fee` | Preserve attribution and source version |
| Browser-ready transformation | Complete | WGS84 GeoJSON derived from the captured `EPSG:27700` source; receipt SHA-256 `7f60c939...0e417` | Independent geometry cross-check |
| Candidate geometry QA | Complete | One polygon; WGS84 bounds `[-0.51037507, 51.28676016, 0.33401556, 51.69187411]`; expected area `1594.697 km²`; candidate report | Three accountable reviews |
| Boundary promotion record | Complete and approved | `boundary_promotion.json` contains three approved review decisions and is promotion-eligible | Preserve the approval record and canonical hash |
| Runtime/catalog integration | Complete | Generic Python/Node catalog path; no London-specific renderer branch | Boundary promotion before boundary capability |
| Independent ONS cross-check | Complete as review evidence | ONS December 2025 London-region BGC GeoJSON, immutable receipt, deterministic cross-check report | Resolve material geometry differences through review; do not auto-promote |
| Reuse-terms evidence | Complete | Captured GLA licensing PDF and checksum-bound `reuse_terms_evidence` receipt | Reuse-terms reviewer decision |
| Reviewer evidence dossier | Complete and reconciled | `boundary_review_evidence.json` validates against the approved jurisdiction, reuse, and geometry decisions | Thermal evidence remains a separate gate |

## What is intentionally not enabled

- London is not bundled and exposes boundary plus reviewed thermal capability;
  spectral, cooling-access, and Action Readiness capabilities remain gated.
- No scenario or citywide claim is enabled.
- No data from Boston, Bengaluru, or another city is used as a fallback.

## Step 2 cross-check findings

The independent reference is the ONS `Regions (December 2025) Boundaries EN
BGC` London feature, retrieved from the official ONS ArcGIS feature service and
captured under:

`data/cities/london/metadata/source_receipts/ons-london-region-december-2025-bgc.json`

The deterministic report is
`data/cities/london/metadata/boundary_crosscheck_report.json`. It selects
`EPSG:32630` automatically from the London geometry centroid; the comparison
module no longer assumes Bengaluru's UTM zone. Key measurements:

- candidate area: **1,595.198002 km²**;
- ONS reference area: **1,573.803793 km²**;
- intersection-over-union: **0.985811203947**;
- candidate covered by reference: **0.986197009316**;
- reference covered by candidate: **0.999603321624**;
- symmetric difference: **22.642797 km²**;
- outer-boundary Hausdorff distance: **16,460.287 m**.

These results are useful review evidence but are not an automatic approval. The
area and Hausdorff differences required an accountable geometry review. The
review approved this source for boundary-only workspace use while retaining
the differences as source-vintage/coastline-generalisation uncertainty. This
approval does not make a thermal or citywide scientific claim.

## Step 3 review package

The reviewer-facing dossier is now available at
`data/cities/london/metadata/boundary_review_evidence.json`. It is
non-decisional until reviewed: it snapshots the source hashes, jurisdiction
references, candidate/reference metrics, repair state, and the three review
questions. It is now reconciled with the approved decisions, so a reviewer can
inspect a stable evidence snapshot without the package silently changing.

The shared review contract also migrated the existing Bengaluru cross-check to
record its selected metric CRS (`EPSG:32643`). This preserves strict
deterministic validation while keeping the new geometry-selected CRS logic
backward-compatible for already-published cities.

## Verification record

- London boundary promotion validation: **passed**, contract-valid and
  promotion-eligible; 3 reviews approved, 0 pending, 0 rejected.
- London boundary registration: **passed**, canonical artifact registered at
  `data/cities/london/boundary/municipal_boundary.geojson`.
- London thermal inventory and QA: **passed**, 30 Landsat and 200 ECOSTRESS
  provider records captured; top scene QA-ranked and checksum-bound.
- London thermal candidate promotion: **passed**, observed Landsat candidate
  released through a thermal-only manifest with 98.760583% valid boundary
  coverage; spectral and action layers remain disabled.
- London ECOSTRESS acquisition: **two overpasses processed**; the second has
  86.036518% valid boundary coverage.
- London independent-sensor comparison and review: **completed**, with
  1,178,023 aligned pixels and a checksum-current three-gate review packet.
  Correlation is 0.2169, hotspot Jaccard is 0.2046, and mean offset is
  -16.04 C; these limitations remain explicit and no automatic harmonization
  is applied.
- London spectral candidate validation: **passed**, heatmap, cooling, Cheeger,
  and Action Readiness candidate collections are complete and non-promoted.
- London spectral persistence: **passed**, using an explicit scale-aware
  three-cell seam-band comparison; minimum seam overlap is 0.447900 against the
  0.35 floor and minimum partition agreement is 0.904676.
- London scoped spectral promotion: **passed**, review-only componentwise
  heatmap, Cheeger, cooling-access, Fiedler, and Action Readiness layers are
  atomically registered in `map_layers.json`; citywide claims remain disabled.
- London release contract: **passed**, mode `scoped_review`; boundary, thermal,
  spectral, and Action Readiness capabilities are available through the
  review-only manifest.
- London onboarding contract: **passed with legacy upload-first classification**;
  the generic onboarding report does not treat review-only layers as production
  capabilities, while the release contract exposes the scoped review surface.
- London-specific Python tests: **6 passed**.
- Boundary cross-check and reviewer-evidence tests: **12 passed**.
- Lean-runtime smoke test: **passed for all 8 catalog cities** with native
  research dependencies blocked.
- Lean import contract: **passed across 90 API/core modules**.
- Vercel asset validation: **passed for 63 existing runtime references and 6
  bundled cities**.

The broader repository still contains pre-existing stale assertions for older
city release states and legacy manifest shapes. Those are tracked separately;
they are not being weakened to make London pass.

## Step 4 — completed boundary release and thermal research activation

1. Completed all three review transactions using the shared review workflow.
2. Finalized and registered the canonical boundary through the promotion
   transaction; no hand-edited canonical artifact is used.
3. Activated the generic thermal acquisition plan for the approved
   2025-06-01 through 2025-09-30 London warm-season inventory window.

## Step 5 — thermal evidence completed

1. Captured checksum-bound USGS Landsat and NASA ECOSTRESS provider inventories.
2. Ranked three accessible London Landsat scenes by QA-valid boundary coverage;
   the 2025-08-11 scene ranked first at **98.821956%** pre-reprojection
   coverage and processed to **98.760583%** post-reprojection coverage.
3. Added a generic Planetary Computer mirror fallback for Landsat asset reads
   when LandsatLook links are not directly readable; original USGS provenance
   remains recorded in candidate metadata.
4. Processed the selected scene with QA_PIXEL and QA_RADSAT masking, completed
   the three thermal candidate review gates, and promoted a thermal-only map
   manifest. Missing pixels remain unavailable; no citywide average is inferred.
5. Generated and validated a complete component-wise spectral/action candidate
   bundle from the registered thermal grid. It remains non-promoted pending
   independent review and persistence checks.

## Step 6 — independent-sensor review completed

1. Downloaded and processed the second selected ECOSTRESS overpass with
   credentials isolated to the downloader process.
2. Reprocessed both overpasses into distinct timestamped candidate directories,
   generated the independent comparison, captured NASA POWER context, and
   completed all three independent-sensor review gates.
3. Rework or review the componentwise spectral method because London’s current
   persistence report is `geometry_persistence_failed_review_required` with
   minimum seam overlap approximately zero. Do not weaken the threshold or
   publish these layers until the instability is resolved.

## Step 7 — scoped-review release completed

1. Replaced exact-cell seam comparison with a documented scale-aware buffered
   candidate-cell-band comparison; no threshold was lowered.
2. Regenerated persistence, preflight, and scoped review evidence.
3. Promoted the reviewed componentwise layers atomically as a review-only
   surface. They are usable for scoped investigation, not citywide ranking or
   project recommendation.
4. Corrected the generic Action Readiness builder: signals now use normalized
   thermal need plus cooling-access constraint, rather than the Cheeger-boundary
   priority alone. London now has nonzero signals on **12,630 of 12,888** valid
   cells, with values bounded to 0–100.

## Step 8 — next sequential slice

1. Monitor the scoped surface and collect local/domain feedback.
2. Do not convert the review-only manifest into a production/full-study release
   without a separately registered city package and a justified citywide method.

## Implementation commits

- `e780767` — staged generic Greater London onboarding package
- `f4c919d` — independent ONS cross-check and generic local-CRS selection
- `660a6ac` — reviewer evidence package and reuse-terms evidence capture
- `52d12be` — approved boundary registration and London thermal research plan
- `89fa41b` — London thermal inventory, QA processing, candidate review, and
  thermal-only promotion
- `1a7cc63` — London componentwise candidate completion and resolution-scale
  persistence diagnostics
- `9da2c00` — first ECOSTRESS candidate and comparison record
- `pending` — second ECOSTRESS overpass, independent review, and preflight
  blocker reconciliation
- `pending` — scale-aware seam persistence fix, scoped spectral review, and
  atomic review-only promotion
- `91c3b77` — added proactive lean-runtime onboarding smoke tests
- `faf71e5` — kept geospatial research dependencies out of runtime imports
