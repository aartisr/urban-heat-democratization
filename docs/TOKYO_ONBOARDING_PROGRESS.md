# Tokyo onboarding progress

Last updated: 2026-12-10

This is the implementation audit trail for Tokyo. It records completed slices
without implying that a later evidence or release gate has passed.

## Current state

**Upload-first identity and jurisdiction scope registered. The mainland study
boundary is verified, approved, and registered. Thermal provider inventory is
now captured for the approved seasonal window, while observations remain
unprocessed and unpromoted.**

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
| Candidate provenance receipt | Complete | Derived mainland candidate captured through the shared immutable source-receipt path; receipt remains linked to the MLIT source URL |
| Reuse-terms evidence capture | Complete, review-required | Official MLIT N03 terms/specification page captured with checksum and linked from the promotion record |
| Independent reference capture | Complete, quarantined | ArcGIS Tokyo administrative reference captured with checksum; its broader apparent scope is explicitly not treated as a mainland match |
| Cross-check performance hardening | Complete | Shared geometry comparison avoids redundant single-feature unions and clips only the exact overlap operand to the candidate envelope; full-scope mismatch metrics remain preserved |
| Independent geometry cross-check | Complete, review evidence | Candidate coverage is 99.9958%; broader reference-only area is 417.35 km² and is retained as explicit scope-mismatch evidence (`IoU 0.8102`) |
| Jurisdiction notification capture | Complete, review-required | Official Tokyo Metropolitan Government municipality page captured with checksum for reviewer dossier use |
| Reviewer evidence dossier | Complete, reviewer-ready | `boundary_review_evidence.json` validates against checksum-bound source receipts and the cross-check report; it records scope mismatch and unresolved human questions |
| Independent-sensor review packet | Complete, review-required | 13 ECOSTRESS comparisons, the bounded NASA POWER context receipt, sparse-pass handling, and all three accountable review gates are checksum-bound; packet is review-ready but not promotion-eligible |
| Runtime gate performance | Complete | Promotion/onboarding validation now checks checksum-bound review evidence without repeating native GIS overlays; explicit `--recompute-crosscheck` remains available for CI/research |
| City-directory visibility | Complete | Frontend catalog reconciliation now retains every canonical catalog identity when a successful API response is stale or incomplete; Tokyo is included in offline/static/API paths |
| Generic new-city bootstrap | Complete | `scripts/init_city.py` now registers the canonical catalog entry, creates a clean upload-first workspace, validates identity inputs, and prints the shared next-step commands |
| Bootstrap contract preflight | Complete | The initializer runs the same onboarding contract used by the API/UI and refuses to finish if the generated city is blocked |
| All-city catalog gate | Complete, legacy migrations disclosed | Migrated legacy boundary and thermal-plan records for Boston, New York City, Chicago, Los Angeles, and Houston to shared fail-closed schemas; the all-city catalog validator now passes |
| Thermal acquisition planning | Inventory-ready | Tokyo now has a valid Landsat-primary/ECOSTRESS-secondary acquisition plan, an approved June–September inventory window, captured provider metadata, explicit QA rules, and no-promote semantics |
| Mainland boundary candidate | Complete, review-only | 151 mainland administrative features dissolved into a WGS84 MultiPolygon; 6,026 non-mainland/source features excluded |
| Boundary geometry review/promotion | Complete and registered | Three accountable reviews approved; canonical mainland geometry is checksum-bound and registered through the shared promotion gate |
| Thermal acquisition | Promoted thermal-only; ECOSTRESS coverage insufficient | 47 USGS Landsat candidates and 72 NASA ECOSTRESS granules captured; the reviewed top Landsat candidate is released as scoped thermal evidence, while ECOSTRESS remains review-gated |
| Independent ECOSTRESS comparison | Thirteen overpasses processed; 98.92% temporal union | June 3, 11, 16, 19, July 8, July 10, July 14, July 16, July 18, July 22, August 1, August 5, and August 14 are checksum-bound and compared; the measured ECOSTRESS-only union remains 98.9215% with 3,439 boundary pixels still uncovered |
| Spectral/cooling candidates | Generated, non-promoted, review-required | Three conservative resolutions generated from the registered Landsat grid; 19,830 high-resolution heat/cooling cells and 943 Cheeger seam cells validate with component scope preserved |
| Action Readiness | Generated, non-promoted, review-required | Deterministic candidate overlays generated alongside the componentwise heat/cooling layers; no citywide ranking or recommendation is asserted |
| Scoped spectral preflight | Valid, blocked preconditions | Persistence passes (`min partition agreement 0.9398`, `min seam overlap 0.4068`), while scale sensitivity is explicitly retained (`conductance ratio 1.4785`) and three review blockers remain |
| Scoped spectral release review | Approved and promoted review-only | `scoped_spectral_review.json` has six total accountable decisions across independent-sensor and scoped-spectral gates; the atomic promotion now exposes componentwise layers while preserving non-citywide limitations |
| Full release/deployment parity | Blocked by accountable decisions and release gates | Thermal-only release is active; independent-sensor, scale-sensitivity, scoped spectral release, and downstream full-study decisions remain required |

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

Expected result: catalog, jurisdiction, boundary, thermal-plan, and inventory
contracts pass; Tokyo remains not ready for release because no processed
thermal observation or downstream spectral/action evidence exists. That is the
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
- Derived candidate receipt: `mlit-n03-20230101-tokyo-mainland-boundary.json`
  is checksum-bound to the candidate GeoJSON and retains the MLIT archive URL,
  publisher, reuse terms, and quarantine status.
- Reuse evidence receipt: `mlit-n03-data-terms-2023.json` is checksum-bound to
  the captured official MLIT N03 terms/specification page and is now linked by
  `source.reuseEvidenceReceipt` in the promotion record. Human confirmation of
  the applicable attribution/duplication conditions remains required.
- Independent reference receipt:
  `arcgis-tokyo-administrative-reference-20240506.json` is checksum-bound to a
  captured ArcGIS Tokyo administrative layer. The layer is retained as
  reference-only because its single Tokyo feature appears broader than the
  selected mainland scope; no automatic geometry match is claimed.
- Cross-check implementation hardening: single-feature GeoJSON inputs no
  longer pass through redundant `unary_union` operations, and overlap is
  computed against an exact candidate-envelope clip while retaining the full
  reference area for mismatch reporting. A clean Tokyo comparison rerun is
  still pending because the detailed reference geometry exceeded the local
  execution window before this optimization.
- Cross-check rerun completed after hardening. The candidate covers
  `99.9958%` of the ArcGIS reference, while the reference contains
  `417.349675 km²` outside the candidate and has `IoU=0.810178646804`. This is
  consistent with the reference representing a broader Tokyo scope; it is a
  review finding, not a promotion decision.
- Official TMG jurisdiction notification receipt:
  `tmg-tokyo-municipalities-jurisdiction-20261210.json`.
- Reviewer dossier: `boundary_review_evidence.json` validates with deferred
  native-GIS recomputation because the cross-check report is already
  checksum-bound; CI/research can rerun the full spatial comparison. The
  dossier remains a review snapshot (`promotionAllowed=false` by design); the
  corresponding promotion record now contains the accountable approvals.
- City-directory regression coverage: web tests now assert Tokyo is present in
  the canonical catalog and that a successful API response missing Tokyo is
  reconciled with the canonical build-time catalog. PWA preparation also stages
  Tokyo in `web/public/city-catalog.json`.
- Boundary promotion gate: `validate_city_boundary_promotion.py --city-id
  tokyo` passed with `contractValid=true`, `status=approved`, and
  `promotionEligible=true`; the canonical artifact is registered with a
  checksum-bound registration marker.
- Thermal inventory discovery: deterministic provider requests were generated
  from the registered boundary and reviewed date window. The bounded fetch
  captured 47 Landsat STAC features and 72 ECOSTRESS CMR granules. The plan
  now reports `status=inventory_ready`; `scene_inventory.json` and both exact
  provider responses are checksum-bound, with `truthStatus` explicitly set to
  `provider_metadata_not_observations` and `outputsPromoted=false`.
- Thermal QA ranking and processing: five Landsat candidates met the bounded
  25% reported-cloud scan filter. The top candidate,
  `LC08_L2SP_107035_20260617_20260626_02_T1_ST`, measured 96.0816% valid
  coverage before reprojection and processed to 95.9877% valid coverage within
  the canonical boundary. The resulting observed candidate contains
  1,656,937 valid pixels, is checksum-bound to the inventory, QA report,
  boundary, and processing approval, and remains `candidate_not_promoted`.
- Thermal candidate review: `thermal_candidate_review.json` validates with
  all automated checks passing. The three accountable gates—source/QA,
  spatial coverage, and interpretation/scope—were approved with explicit
  limitations, then finalized without changing the candidate arrays.
- Thermal promotion: the atomic promotion transaction passed with
  `promotionEligible=true`. Tokyo now has a checksum-bound thermal source,
  map manifest, and promotion record. The release is intentionally
  `thermal_only`: one observed daytime Landsat scene, 95.99% valid within the
  registered mainland boundary, with missing pixels unavailable and no
  spectral, action-readiness, or planning claims released.
- ECOSTRESS selection: the checksum-bound selection contract passed using the
  registered 72-granule inventory. Two paired overpasses were selected near
  the promoted Landsat observation (2026-06-16 and 2026-06-19; four granules
  total). The selection remains non-promoted and explicitly requires boundary
  QA after download.
- ECOSTRESS access check: metadata is available, but no Earthdata credentials
  are present in the runtime environment. Authenticated download is therefore
  blocked at the correct boundary; credentials must be supplied only through
  process environment variables and will never be written to the repository.
- Independent thermal comparison: the quoted-glob failure was fixed in the
  generic comparison CLI; it now expands metadata patterns before applying
  the existing city-scope checks. Both Tokyo overpasses compare successfully,
  but the report is `independent_sensor_data_insufficient`: ECOSTRESS valid
  boundary coverage is `58.84%` and `68.13%`, below the shared `80%` review
  floor. Correlation and hotspot metrics are retained for diagnosis, while no
  independent-sensor review eligibility or promotion is inferred.
- Complementary-overpass follow-up: June 3 and June 11 were processed and
  added to the comparison. Across all four available ECOSTRESS observations,
  the union of valid masks covers `88.7810%` of the registered boundary; the
  remaining `35,773` boundary pixels have no valid ECOSTRESS observation. The
  individual comparison remains `independent_sensor_data_insufficient`, and
  the union is not treated as an instantaneous surface.
- Additional-overpass follow-up: the July 8 paired overpass processed after a
  transient provider retry and contributed complementary valid pixels. Across
  five retained overpasses, the measured ECOSTRESS-only union now covers
  `97.2101%` of the registered boundary, leaving `8,896` pixels without a
  valid ECOSTRESS observation. Individual observations still do not meet the
  80% review floor, so this remains a temporal coverage result—not a released
  instantaneous surface.
- July 10 follow-up: the paired overpass processed with `75.6301%` valid
  boundary coverage and raised the six-overpass ECOSTRESS-only union to
  `98.5379%`. Only `4,662` registered-boundary pixels remain without a valid
  ECOSTRESS observation. The comparison remains non-promoted because the
  individual observations are still below the 80% review floor.
- July 14 follow-up: the paired overpass processed with `18.7396%` valid
  boundary coverage and raised the seven-overpass ECOSTRESS-only union to
  `98.6050%`. Only `4,448` registered-boundary pixels remain without a valid
  ECOSTRESS observation. The comparison remains non-promoted because the
  individual observations are still below the 80% review floor.
- July 16 follow-up: the paired overpass processed with only `0.2932%`
  valid boundary coverage and is rejected as a promotion candidate. It is
  retained as a checksum-bound negative result; the independent comparison
  remains non-promoted and review-ineligible.
- July 18 follow-up: the paired overpass processed with `4.4678%` valid
  boundary coverage and raised the nine-overpass ECOSTRESS-only union to
  `98.6264%`. Only `4,380` registered-boundary pixels remain without a valid
  ECOSTRESS observation. No individual overpass meets the 80% review floor.
- Remaining-coverage map: generated the checksum-bound
  `metadata/ecostress_coverage_gap.geojson` and report from all nine
  processed ECOSTRESS masks. It contains `4,380` uncovered boundary pixels
  in `1,175` gap regions and records every input metadata/mask hash. This is a
  targeting diagnostic only, not a heat or priority layer.
- July 22 follow-up: the paired overpass processed with `39.5744%` valid
  boundary coverage and raised the ten-overpass ECOSTRESS-only union to
  `98.7455%`. The regenerated gap map now contains `4,000` uncovered pixels
  in `886` gap regions.
- August 1 follow-up: the next planned overpass processed with `1.7578%`
  valid boundary coverage and raised the eleven-overpass ECOSTRESS-only union
  to `98.7534%`. The regenerated gap map now contains `3,975` uncovered
  pixels in `868` gap regions. This remains a targeting diagnostic, not an
  instantaneous observation, and no individual overpass meets the shared
  `80%` review floor.
- Next acquisition targeting: generated the checksum-bound 15-overpass plan
  `metadata/ecostress_acquisition_selection_extended15.json`; its next new
  candidate is paired tiles from the August 5, 2026 overpass (index `14`).
  The plan remains download-ready but non-promoted until authenticated assets
  are acquired, processed, and compared against the gap diagnostic.
- August 5 follow-up: the paired overpass processed with `50.7615%` valid
  boundary coverage and raised the twelve-overpass ECOSTRESS-only union to
  `98.9215%`. The regenerated gap map now contains `3,439` uncovered pixels
  in `462` gap regions. This remains a targeting diagnostic, not an
  instantaneous observation, and no individual overpass meets the shared
  `80%` review floor.
- Inventory screen: the remaining registered inventory contains twelve
  unprocessed paired two-tile overpasses after August 5. Metadata does not
  expose a trustworthy cloud-free coverage forecast, so the next candidate is
  the earliest remaining paired overpass, August 14, 2026. A 16-overpass
  checksum-bound plan is recorded at
  `metadata/ecostress_acquisition_selection_extended16.json` (index `15`).
- August 14 follow-up: the paired overpass produced only `0.0009%` valid
  boundary coverage (3 pixels) and did not change the union or gap map. This
  negative result confirms that metadata-only date selection cannot reliably
  improve instantaneous coverage; the acquisition experiment is closed and
  the evidence should move to independent-sensor review.
- Independent-sensor packet: extended the bounded NASA POWER hourly context
  receipt through August 14, made review-dossier construction tolerant of a
  scientifically valid but below-threshold comparison, and made null metrics
  from sparse passes explicit instead of crashing. The dossier and Markdown/
  JSON reviewer packet both validate with three pending accountable gates.
- Spectral/cooling/Action Readiness technical slice: generated three
  non-promoted componentwise candidate sets from the checksum-bound Landsat
  grid at maximum analyzed dimensions 80, 120, and 160. Candidate geometry,
  component identity, cooling-access values, and Action Readiness signals
  validate; graph sensitivity and geometry persistence were computed. The
  scoped spectral preflight validates with status `blocked_preconditions`,
  preserving the independent-sensor, scale-sensitivity, and scoped-release
  decisions instead of publishing unsupported citywide layers.
- Scoped spectral release review: prepared the pending review dossier against
  the checksum-current preflight. The active map manifest remains unchanged by
  design, so these layers are not yet visible as release layers.
- Scoped spectral promotion: recorded the approved project-owner decisions and
  atomically updated `metadata/map_layers.json` to expose observed heat,
  Cheeger, Fiedler, cooling-access, and Action Readiness layers in
  `validated_review` mode. Artifact validation passes; the manifest warning
  explicitly says these are scoped candidates, not citywide production
  surfaces.
- Independent TMG area check: `627.51 + 783.95 + 375.86 = 1,787.32 km²`,
  candidate difference `0.315%`, within the declared 1% tolerance. The TMG
  source distinguishes wards, Tama, and islands; it does not by itself approve
  the candidate geometry.
- `make validate-city-catalog`: the pre-existing malformed Boston promotion
  and thermal-plan records were migrated to valid fail-closed legacy records.
  The all-city gate now has a truthful contract result instead of silently
  accepting legacy approval metadata.
- All-city validator result after the broader legacy migration: **passed** —
  9 canonical cities and 16 aliases validated. Legacy records remain blocked
  from independent promotion until provenance-complete migrations are done.

The all-city catalog gate is passing. Tokyo is now a valid scoped-review release
with spectral and Action Readiness capabilities exposed through the canonical
manifest. It is not a full-study/citywide release: the independent-sensor
limitations, component scope, and missing coverage remain explicit.

The selected scope is recorded at
`data/cities/tokyo/metadata/jurisdiction_decision.json`. The canonical
boundary is now registered and approved; the scope decision remains explicitly
limited to Tokyo Metropolis mainland.

## Next sequential slice

Boundary review and registration are complete for the explicitly selected
Tokyo Metropolis mainland scope. Thermal inventory discovery, candidate
ranking, processing, review, and scoped thermal-only promotion are complete.
Independent ECOSTRESS selection, authenticated download, QC processing, and
comparison are complete for thirteen overpasses. Their combined valid-mask union
remains `98.9215%`, leaving 3,439 uncovered boundary pixels, while the
individual observations remain below the shared 80% review floor. Further
blind acquisition is not justified by the registered inventory. The
checksum-bound independent-sensor review packet is now ready and must present
the temporal union as a diagnostic while requesting an accountable decision on
the 80% instantaneous-observation gate. The componentwise spectral, cooling,
and Action Readiness candidates are now promoted as review-only layers after
the independent-sensor, scale-sensitivity, and scoped-release decisions were
recorded. Full-study/citywide release remains blocked by the explicit
component scope and independent-sensor limitations.
independent-sensor evidence, spectral/cooling layers, action-readiness, and
their accountable review contracts pass.

## Release principles

- A stage is complete only when its machine-readable contract passes.
- A candidate is not a release.
- Missing values remain unavailable or carry a precise reason.
- Source and derived checksums must remain bound.
- Mainland/island and disconnected graph components must not be bridged.
- All Tokyo-specific behavior belongs in data and provenance, not shared-code
  city branches.
