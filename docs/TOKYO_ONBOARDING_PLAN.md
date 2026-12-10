# Tokyo, Japan onboarding plan

## Purpose and decision required

This document defines the evidence-gated plan for onboarding Tokyo without
turning an ambiguous place name into an incorrect citywide claim. It follows
the shared city onboarding runbook and is intended to require configuration,
provenance, and validated artifacts—not Tokyo-specific branches in the map,
API, or readiness code.

The first decision is jurisdictional. “Tokyo” can mean:

1. **Tokyo Metropolis (`Tokyo-to`)**: the prefecture-level government area,
   including the 23 special wards, Tama-area municipalities, and remote island
   municipalities;
2. **the 23 special wards**: the dense urban core, often what users mean by
   central Tokyo;
3. **the mainland Tokyo urban study area**: the 23 wards plus selected Tama
   municipalities; or
4. **Greater Tokyo**: a multi-prefecture metropolitan region, which is not a
   single municipal study boundary.

### Recommended first release

Use a catalog jurisdiction choice rather than silently deciding from the
display name. The recommended first study scope is **Tokyo Metropolis
mainland**, with the 23 wards and Tama municipalities included only if the
authoritative boundary source and thermal coverage support that exact scope.
Keep the remote islands as explicit excluded geography or a later separate
package. Do not call a mainland package “all Tokyo Metropolis,” and do not use
Greater Tokyo as a city boundary.

If the product owner instead wants the legal prefecture-wide extent, select
`tokyo-metropolis` and include the islands in the boundary and coverage
accounting. The graph pipeline must remain component-wise; it must never bridge
the mainland and islands with fabricated adjacency.

The jurisdiction decision is not complete until it records:

- the selected scope ID and Japanese/English labels;
- the included municipalities and excluded geography;
- the legal authority and boundary vintage;
- the intended audience and decisions supported;
- whether results are mainland-only, 23-ward-only, or prefecture-wide; and
- a named technical owner and data/domain reviewer.

## Source reconnaissance

The Tokyo Metropolitan Government provides an official open-data catalog and
Tokyo data platform for government-held datasets. The Geospatial Information
Authority of Japan (GSI) provides the national Fundamental Geospatial Data
download service and documents administrative-area polygons, including Tokyo
wards and municipalities. These are candidate sources, not automatically
promoted inputs.

Primary source candidates:

- [Tokyo Metropolitan Government Open Data / Smart City Tokyo data platform](https://www.smart-tokyo.metro.tokyo.lg.jp/en/database/)
- [Tokyo Open Data API usage and catalog documentation](https://spec.api.metro.tokyo.lg.jp/spec/usage?lang=en)
- [GSI Fundamental Geospatial Data download service](https://service.gsi.go.jp/kiban/app/map/)
- [GSI administrative-area file specification](https://service.gsi.go.jp/kiban/contents/screen/basismap/documents/FGD_DLFileSpecV2.0.pdf)
- [Tokyo Metropolitan Government FY2025 profile](https://www.english.metro.tokyo.lg.jp/documents/d/english/tokyo-city-profile-and-government_fy2025-edition)

The first boundary candidate should come from the Tokyo Metropolitan
Government or GSI and must identify the administrative vintage and whether it
includes islands, water, ward boundaries, and municipal boundaries. A GSI or
other independent administrative product should be used as the cross-check;
it must not be copied into the active package merely because its outline looks
similar.

Thermal and land-cover acquisition should use the repository’s existing
provider adapters and contracts. Candidate sources include Landsat Collection
2 Level-2 surface-temperature products, ECOSTRESS observations, and documented
land-cover/canopy sources. Availability, licensing, scene selection, QA, and
authentication must be recorded per source. A source name alone is not
evidence that a usable scene exists.

## Non-negotiable design principles

### One canonical identity

Use the stable city ID `tokyo` only after the jurisdiction transaction selects
the scope. Suggested aliases should be limited to unambiguous forms such as
`tokyo-japan` and `tokyo-to`; do not alias `greater-tokyo`, `kanto`, `tokyo-23-
wards`, or `city-of-tokyo` to the same package.

### No cross-scope fallback

The runtime must never substitute:

- Greater Tokyo for Tokyo Metropolis;
- the 23 wards for the whole metropolis;
- a ward or municipality for the selected city package;
- a Japanese national or Kanto outline for a missing Tokyo boundary; or
- another city’s thermal, spectral, canopy, or planning data.

Missing Tokyo evidence must remain visibly unavailable or blocked.

### Release truth is capability-based

The catalog, canonical map manifest, artifact validator, onboarding contract,
API, PWA staging script, and frontend capability presentation must consume the
same registered artifacts. A city may not become released because a filename
exists, and a valid released package must not regress to upload-first because a
stale acquisition workflow response is temporarily unavailable.

### Honest spatial coverage

Every thermal and derived layer must report valid-cell count, total candidate
cell count, coverage fraction, date window, resolution, CRS, QA exclusions,
and component count. Missing pixels remain missing. Mainland/island
separation, water masking, cloud masking, and disconnected graph components
must be visible limitations rather than silently filled cells.

### Deterministic and replaceable outputs

The same source checksums, processing version, parameters, and manifest must
produce the same feature IDs, geometry, score fields, counts, and release
status. Derived Action Readiness may be generated from a validated aligned
thermal/cooling pair when no explicit action layer exists, but it must be
written to the staged static asset path so the browser can load the complete
grid rather than only the bounded API preview.

## Target package structure

```text
data/cities/tokyo/
├── boundary/
│   └── municipal_boundary.geojson
├── context/
│   ├── municipalities.geojson              # optional, non-authoritative context
│   └── study_scope.geojson                 # optional explicit mainland scope
├── guides/
│   └── study_guide.md
├── metadata/
│   ├── city_profile.json
│   ├── map_layers.json                     # canonical runtime manifest
│   ├── source_manifest.json                # URLs, publishers, dates, hashes
│   ├── boundary_promotion.json             # jurisdiction, CRS, QA, reviews
│   ├── thermal_sources.json                # promoted source metadata
│   ├── thermal_acquisition_plan.json       # discovery and QA workflow
│   ├── graph_readiness.json                # coverage and component diagnostics
│   └── ui_upload_manifest.json             # only when UI registration needs it
├── overlays/
│   ├── cheeger_bottleneck.geojson
│   ├── cooling_access.geojson
│   ├── fiedler_partition.geojson           # optional
│   └── action_readiness.geojson            # explicit or deterministically derived
├── sources/
│   └── ...                                 # immutable captured source receipts
└── thermal/
    ├── inventory/
    └── processed/
```

Candidate outputs must remain in a clearly named run directory, for example
`overlays/landsat_2026_componentwise_candidate/`, with
`outputsPromoted: false`, input hashes, processing parameters, coverage,
component counts, and limitations. Only an explicit promotion transaction may
move a candidate into the active manifest.

## Delivery stages and exit gates

| Stage | Repository outcome | Exit gate |
| --- | --- | --- |
| 0. Identity and jurisdiction | `tokyo` catalog record plus explicit scope choices | Catalog, aliases, jurisdiction schema, and no-fallback tests pass |
| 1. Boundary candidate | Captured official source and derived WGS84 candidate | Source receipt, CRS conversion, geometry QA, bounds, and independent cross-check complete |
| 2. Boundary promotion | Checksum-bound municipal/study boundary | Three accountable reviews and atomic promotion pass |
| 3. Thermal acquisition | Validated Landsat/ECOSTRESS inventory and QA reports | Scene selection, units, dates, resolution, CRS, QA mask, and coverage contract pass |
| 4. Thermal release | Promoted observed thermal surface | Promotion record, checksums, truth status, and missing-pixel behavior pass |
| 5. Derived candidates | Component-wise Cheeger, cooling, Fiedler, and Action Readiness candidates | Alignment, field, geometry, score, and component contracts pass; outputs remain candidates |
| 6. Scoped review release | Explicitly scoped spectral package | Independent comparison, sensitivity, local/domain review, and scope decision pass |
| 7. Full parity release | Tokyo appears in the same released workflow as other supported cities | All runtime, deployment, browser, asset, API, and reproducibility gates pass |

The stage labels are contract outcomes, not completion percentages. A later
stage cannot promote itself because files happen to exist.

## Step-by-step implementation plan

### Tokyo-0 — Add identity and jurisdiction choices

1. Add `tokyo` to `data/city_catalog.json` with:
   - display name `Tokyo` and region `Kanto, Japan`;
   - nullable baseline and canopy values until source-backed records exist;
   - `defaultCrs` set only after inspecting the selected boundary source;
   - conservative expected bounds for the selected mainland or prefecture scope;
   - aliases that do not collapse distinct jurisdictions;
   - `requiresUploadedBoundary: true` until promotion;
   - jurisdiction options for Tokyo Metropolis, mainland Tokyo, 23 wards, and
     Greater Tokyo, each with an explanation and explicit exclusion notes.
2. Add no Tokyo branch to `core/cities.py`, API routing, map rendering, or
   frontend components.
3. Validate identity and aliases:

```bash
make validate-city-catalog
PYTHONPATH=. .venv/bin/python scripts/validate_city_onboarding.py \
  --city-id tokyo --json
npm run test:server
PYTHONPATH=. .venv/bin/python -m pytest --strict-markers \
  tests/test_city_agnostic_contract.py tests/test_city_onboarding_contract.py -q
```

Expected initial state: `upload_first`, with no boundary, thermal, spectral,
Action Readiness, or scenario claims.

### Tokyo-1 — Capture and inspect the boundary

1. Select the jurisdiction transaction before downloading geometry.
2. Capture the official source bytes exactly once with a source receipt; do
   not overwrite an existing capture.
3. Preserve publisher URL, retrieval timestamp, source version, license/reuse
   terms, source checksum, original CRS, and source layer name.
4. Convert to WGS84 only through a deterministic, recorded transformation.
   Retain the original source artifact and transformation metadata.
5. Run geometry inspection and reject:
   - rectangular expected-bounds substitutes;
   - a 23-ward outline when the selected scope is Tokyo Metropolis;
   - a prefecture outline when the selected scope is mainland-only;
   - a Greater Tokyo outline;
   - self-intersections, invalid rings, coordinate-order errors, and unexplained
     missing islands or municipal pieces.

Suggested commands:

```bash
PYTHONPATH=. .venv/bin/python scripts/capture_city_source.py --help
PYTHONPATH=. .venv/bin/python scripts/inspect_city_boundary_candidate.py \
  --city-id tokyo --input <captured-boundary>
PYTHONPATH=. .venv/bin/python scripts/prepare_city_boundary_review.py --help
PYTHONPATH=. .venv/bin/python scripts/validate_city_boundary_promotion.py \
  --city-id tokyo
```

The candidate must be independently cross-checked against GSI or another
authoritative administrative product. Differences in coastline, reclaimed
land, islands, or municipal vintage must be explained in the review record.

### Tokyo-2 — Promote the boundary atomically

Create `metadata/boundary_promotion.json` through the shared review tooling.
It must bind:

- selected jurisdiction ID;
- source and derived SHA-256 hashes;
- source CRS and target CRS;
- deterministic transformation method;
- geometry, topology, area, and bounds reports;
- authoritative cross-check URL and result;
- reuse/licensing terms;
- geometry QA, jurisdiction-scope, and reuse-terms reviews; and
- promotion timestamp and reviewer identities.

Promotion must fail closed if any hash, scope, review, or cross-check is stale.
After promotion, run both Python and Node validators and verify that the API
returns Tokyo’s boundary—not Boston or a generic fallback.

### Tokyo-3 — Acquire thermal evidence

Use the existing thermal acquisition contract and preserve a source-specific
plan. For each candidate scene/overpass record:

- provider, product, sensor, and collection/version;
- acquisition time in UTC and local JST context;
- spatial resolution and CRS;
- thermal units and calibration/provenance;
- cloud, quality, emissivity, water, and invalid-pixel masks;
- scene footprint versus selected Tokyo scope;
- expected valid pixel count and coverage fraction;
- download/checksum receipt; and
- whether authentication or an external credential is required.

Landsat should provide the reproducible baseline where coverage and QA pass.
ECOSTRESS should be treated as independent temporal/spatial evidence, not as a
replacement for a missing Landsat observation. Do not label a candidate
“citywide” until coverage and boundary intersection are measured.

Required output behavior:

- no-data pixels stay unavailable;
- water and masked pixels are not silently converted to zero heat;
- the API reports observed versus modeled cells separately;
- partial coverage is shown as partial coverage; and
- no action or planning claim is released from thermal data alone.

### Tokyo-4 — Process and promote thermal surfaces

Run the shared QA and promotion flow. The promotion record must bind the
processed array, metadata, valid mask, source receipt, and checksum. Validate:

```bash
PYTHONPATH=. .venv/bin/python scripts/validate_thermal_promotion.py \
  --city-id tokyo
PYTHONPATH=. .venv/bin/python scripts/validate_city_onboarding.py \
  --city-id tokyo --json
```

If the first overpass is incomplete, add another independently validated
overpass rather than filling gaps. Replication should report improvement in
coverage and its remaining gaps, not simply overwrite the first observation.

### Tokyo-5 — Generate aligned derived candidates

Generate the spectral triad only from a single aligned Tokyo study grid or an
explicitly documented component-aware transformation:

1. thermal surface and valid mask;
2. graph/cell geometry with stable cell IDs;
3. Cheeger bottleneck output;
4. cooling-access output;
5. optional Fiedler partition; and
6. Action Readiness output, explicit or deterministically derived.

Every output must carry `cityId`, scope ID, source hashes, processing version,
component ID, cell ID, geometry provenance, truth status, and score semantics.
The graph must remain component-wise for disconnected Tokyo islands or any
other disconnected valid-data components. No nearest-neighbor bridge may be
introduced merely to make a citywide graph connected.

Action Readiness must be treated as an investigation signal. It is not an
approved intervention site, a causal impact estimate, a budget commitment, or
a prediction of future air temperature. If the manifest has no explicit
Action Readiness file but the aligned cooling/thermal contract permits a
derived surface, the shared build must stage the complete generated GeoJSON
for browser lazy loading; the API preview may remain bounded for serverless
response size.

### Tokyo-6 — Review, sensitivity, and scope decision

Before release, produce a review packet containing:

- source and boundary provenance;
- thermal QA and coverage diagnostics;
- independent ECOSTRESS/Landsat comparison where available;
- sensitivity to cloud/water/quality masks;
- sensitivity to graph threshold and component handling;
- score distributions and constant/degenerate-layer checks;
- mainland versus island and ward/municipality scope limitations;
- local climate or urban-data interpretation review;
- reuse/licensing review; and
- a decision on `coverage_constrained_review` versus full-study release.

Conflicting reviews remain visible. A technically valid candidate remains
non-promoted until the accountable release decision is recorded.

### Tokyo-7 — Register the canonical manifest

Only after the previous gates pass, create or update
`data/cities/tokyo/metadata/map_layers.json`. It must register:

- the promoted boundary;
- thermal metadata;
- Cheeger and cooling-access paths;
- optional Fiedler and graph-cooling paths;
- an explicit Action Readiness path, or a contract-valid derived fallback;
- release status and scope;
- artifact field mappings; and
- limitations/promotion exceptions.

Do not register a candidate directory as an active release. Validate all paths
remain inside `data/cities/tokyo` and that the manifest is the only runtime
layer-path source.

### Tokyo-8 — Verify API, frontend, and deployment parity

Run the complete city and deployment gates:

```bash
make validate-city-onboarding ONBOARD_CITY=tokyo
PYTHONPATH=. .venv/bin/python scripts/validate_city_release.py \
  --city-id tokyo
PYTHONPATH=. .venv/bin/python -m pytest -q
npm run lint
npm run test:server
npm run build
```

Verify all of the following in a clean checkout and production-like build:

- `/api/v1/cities/tokyo` returns the selected scope and release stage;
- `/api/v1/cities/tokyo/onboarding-contract` agrees with the release state;
- `/api/v1/cities/tokyo/map` has no borrowed-city geometry;
- the boundary, thermal, Cheeger, cooling, and Action Readiness URLs return
  deployable assets;
- full action grids are lazy-loadable, while API previews stay bounded;
- map layer toggles and semantic lenses show only available evidence;
- tooltips populate valid scores or give a precise unavailable reason;
- scenarios remain disabled until action/evidence gates pass;
- city snapshot cards do not display fabricated zeros or blank status;
- the Vercel/PWA asset validator includes every required Tokyo artifact;
- cold-start imports do not require unavailable scientific packages; and
- service-worker/cache behavior serves the new artifact manifest after deploy.

The deployment must be tested from the deployed URL, not only from a local
dev server. Record the deployed commit, build ID, artifact counts, and API
response checks in the Tokyo progress log before announcing release.

## Canonical contract shapes

### Catalog entry

The initial catalog record should be conservative and contain no unvalidated
artifact paths:

```json
{
  "id": "tokyo",
  "name": "Tokyo",
  "region": "Kanto, Japan",
  "aliases": ["tokyo-japan", "tokyo-to"],
  "boundaryCandidates": [],
  "requiresUploadedBoundary": true,
  "bundled": false
}
```

Add `expectedBounds` only after the selected jurisdiction boundary has passed
geometry QA. A city-center coordinate or a Greater Tokyo envelope is not a
substitute for the selected study boundary.

### Map-layer manifest

Once real artifacts exist, the manifest becomes the only runtime layer-path
source. It must validate `cityId`, schema version, repository-contained paths,
file existence, field mappings, scope, truth status, and release state:

```json
{
  "schemaVersion": 1,
  "cityId": "tokyo",
  "boundary": "data/cities/tokyo/boundary/municipal_boundary.geojson",
  "layers": {
    "cheeger": "data/cities/tokyo/overlays/cheeger_bottleneck.geojson",
    "coolingAccess": "data/cities/tokyo/overlays/cooling_access.geojson"
  },
  "thermalMetadata": "data/cities/tokyo/metadata/thermal_sources.json",
  "reviewOnly": true,
  "releaseStatus": "technically validated, scope-limited; promotion pending"
}
```

Do not list an Action Readiness path until it exists and passes its contract.
If the aligned thermal/cooling contract permits deterministic derivation, the
shared build may generate and stage the complete action grid; the manifest and
API must still identify it as derived and retain the limitations.

### Artifact and GeoJSON contracts

Every active artifact receives a stable ID, kind, description, relative path,
source role, truth status, and limitation text. Every active GeoJSON overlay
must be a non-empty `FeatureCollection` with valid geometry, finite
coordinates, stable feature IDs, boundary clipping or documented footprint,
finite numeric scores, and component IDs when graph analysis is component-wise.
The artifact inventory is for traceability; it must not become a second map
configuration mechanism.

## Reusable architecture requirements

Tokyo onboarding should exercise the shared architecture rather than introduce
Tokyo-specific conditionals:

- `data/city_catalog.json` owns identity, aliases, scope choices, and metadata;
- `metadata/map_layers.json` owns active geometry and layer paths;
- the Python artifact/release/onboarding contracts own capability truth;
- the Node server and Python API must produce equivalent map payloads;
- PWA staging must copy explicit assets and deterministically generate valid
  derived action grids when the registered pair supports them;
- the frontend capability presentation must consume capabilities rather than
  infer readiness from filenames, zero counts, or city names; and
- optional scientific dependencies must remain lazy or be included explicitly
  in deployment, so a missing package cannot prevent API cold-start imports.

Any Tokyo-specific rule belongs in data, provenance, or a validated adapter.
It must not be implemented as a city ID branch in shared rendering,
readiness, fallback, or deployment code.

## Acceptance matrix

| Capability | Required evidence | User-facing result before gate | User-facing result after gate |
| --- | --- | --- | --- |
| Identity | Catalog record and aliases | Discoverable Tokyo workspace | Same, with selected scope |
| Boundary | Promoted, hash-bound WGS84 GeoJSON | `Study boundary: Needed` or `In review` | `Verified`, with scope label |
| Thermal | Promoted QA-bound source and coverage | `Not released` / `In review` | `Released`, with observed coverage |
| Local spectral evidence | Registered Cheeger + cooling package | Not released | Released or scoped review |
| Action Readiness | Explicit or valid derived aligned grid | Not available | Available for investigation, with caveats |
| Planning scenarios | Evidence plus action gate and valid API | Not available | Available only after contract passes |
| Reliability demo | Explicit demo/robustness contract | Not run or available in audit | Numeric result only when actually run |
| Deployment | Staged assets and cold-start/API checks | Local-only | Production-parity release |

## Failure modes to prevent

1. **Tokyo is interpreted as Greater Tokyo.** Require jurisdiction selection
   and keep the multi-prefecture region out of the city package.
2. **The 23 wards are treated as the whole metropolis.** Record included and
   excluded municipalities explicitly.
3. **Remote islands disappear without explanation.** Either include them in a
   prefecture-wide scope or mark them excluded and report coverage honestly.
4. **JGD2011/projected coordinates are treated as WGS84.** Preserve source CRS
   and record the deterministic transformation.
5. **A national or Kanto fallback appears when Tokyo data is missing.** Keep
   map, API, address, and scenario fallbacks city-scoped and fail closed.
6. **A single cloud-free-looking scene is called citywide.** Require measured
   valid-pixel coverage and QA evidence.
7. **Disconnected components are bridged.** Keep mainland/island and masked
   components separate.
8. **Action Readiness is computed but not deployed.** Validate both the API
   preview and the complete static lazy-load asset.
9. **Stale onboarding workflow state hides a valid release.** Use the shared
   release capability projection while keeping operational review blockers
   visible.
10. **A local build passes while production fails.** Validate Vercel includes,
    Python imports, generated assets, cache invalidation, and the deployed URL.

## Definition of done

Tokyo is at parity with the other released cities only when:

- the jurisdiction is explicit and reviewable;
- the boundary and every active layer are provenance- and checksum-bound;
- thermal coverage, missing pixels, units, dates, and QA are visible;
- derived layers are aligned, component-aware, deterministic, and reusable;
- Action Readiness is complete or has a truthful unavailable reason;
- all city cards, map lenses, tooltips, exports, API responses, and scenarios
  agree on capabilities;
- no runtime path imports optional scientific packages at cold start unless
  the deployment includes them;
- clean-checkout and production asset checks pass; and
- the deployed URL is verified against the release commit and artifact counts.

Until every condition passes, Tokyo should remain `upload_first`,
`boundary_only`, `thermal_only`, or `validated_review` as appropriate—not be
promoted by changing a catalog flag.

## Progress tracking

Implementation should update a separate
`docs/TOKYO_ONBOARDING_PROGRESS.md` after each stage. Each entry should record:

- date and commit;
- stage and exact scope;
- commands/tests run;
- source and artifact hashes;
- valid/total pixel and feature counts;
- review decisions and unresolved blockers;
- deployment build ID and URL checks; and
- the next explicit action.

The progress file is an audit trail, not a substitute for the machine-readable
contracts or accountable review records.
