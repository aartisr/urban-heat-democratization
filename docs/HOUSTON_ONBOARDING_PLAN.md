# Houston onboarding plan

## Purpose and status

This plan defines how Houston moves from an upload-first city to a validated,
maintainable study package through the same reusable workflow used by Boston,
New York City, Chicago, and Los Angeles.

Houston is currently **upload-first**. No Houston boundary, thermal source,
spectral overlay, cooling-access layer, or action-readiness layer is assumed to
exist until it is supplied, validated, registered, and reproducible. The UI
must not infer readiness from the city catalog alone.

The target is not merely to make Houston appear in the Cities screen. The
target is a city package that is:

- source-backed and provenance-preserving;
- spatially consistent and boundary-clipped;
- validated by the shared Python and Node contracts;
- rendered through the same manifest-driven map path as every other city;
- explicit about observed, derived, estimated, and review-only evidence; and
- safe to deploy from a clean checkout without hidden local files.

## Design principles

### One source of truth

`data/cities/houston/metadata/map_layers.json` is the canonical runtime
manifest for Houston's boundary, thermal metadata, and map layers. The city
catalog supplies identity and the artifact catalog supplies package inventory.
The UI and both API runtimes must resolve the same manifest rather than
reconstructing paths from filenames.

### Configuration over branching

Houston must be onboarded by registering data and metadata, not by adding
Houston-specific conditionals. Shared onboarding, map, upload, provenance,
readiness, and deployment code should remain city-neutral.

### Evidence states are explicit

Every layer must declare whether it is observed, observed-derived, derived,
estimated, illustrative, or synthetic fixture data. Review-only candidates
must remain visibly review-only. A technically complete package is not
automatically a citywide scientific conclusion.

### Fail closed

Missing, malformed, out-of-bounds, or mismatched assets produce a visible
blocked or partial state. The system must never fall back to Boston, reuse
another city's geometry, invent cells, or silently promote a candidate layer.

### Deterministic and reproducible

The same source files, configuration, and declared processing parameters must
produce the same IDs, geometry, score fields, counts, and readiness result.
Checksums and processing metadata must make changes auditable.

### Progressive disclosure

The user sees one clear next action at each stage. Technical provenance,
methodology, limitations, and review gates remain available without forcing
every user to understand spectral graph theory before opening the map.

## Target package structure

Houston should follow the existing city layout. Directory names are stable;
the manifest, not naming conventions, determines which files are active.

```text
data/cities/houston/
├── boundary/
│   └── municipal_boundary.geojson
├── context/
│   └── ...                         # published contextual sources, if used
├── guides/
│   └── study_guide.md
├── metadata/
│   ├── map_layers.json             # canonical map contract
│   ├── source_manifest.json        # publisher, URL, date, license, hashes
│   ├── thermal_sources.json        # observed-derived thermal metadata
│   ├── boundary_provenance.json    # boundary-specific provenance and QA
│   ├── package_manifest.json       # optional package inventory if supplied
│   ├── graph_readiness.json        # component and coverage diagnostics
│   └── ui_upload_manifest.json     # only for UI-registered uploads
├── overlays/
│   ├── cheeger_bottleneck.geojson
│   ├── cooling_access.geojson
│   ├── fiedler_partition.geojson   # optional, if produced and validated
│   └── action_readiness.geojson    # explicit, or deterministic derivation
├── sources/
│   └── ...                         # immutable source-preserved downloads
└── thermal/
    ├── inventory/
    └── processed/                  # only registered, reproducible outputs
```

Candidate artifacts should use a separate, explicit directory such as
`overlays/<run>_candidate/`. They must not overwrite promoted artifacts and
must carry `outputsPromoted: false` plus a stated interpretation scope.

## User journey: zero to complete

The user should be able to complete the workflow from the UI. A shell is not
required for ordinary onboarding.

### Houston-0: discover

- Houston appears in **Cities** with `Needs local data`.
- The card explains that the user must supply a municipal boundary and local
  evidence before the study map is available.
- No Boston, Chicago, or Los Angeles layer is used as a fallback.

### Houston-1: register identity and boundary

- The user selects Houston and chooses **Start onboarding**.
- The browser accepts a GeoJSON `Feature` or `FeatureCollection`.
- The preview shows geometry type, feature count, coordinate extent, and any
  validation errors before save.
- The server validates JSON structure, finite coordinates, non-empty geometry,
  WGS84 interchange coordinates, and the declared Houston envelope.
- The server stores the upload under the Houston workspace and records the
  role-to-file mapping in `ui_upload_manifest.json`.

### Houston-2: register the evidence package

- The user reviews or uploads a source manifest and package manifest.
- The UI shows publisher, source URL, retrieval date, license, checksums,
  processing version, limitations, and declared study scope.
- Registration means the package is organized and traceable; it does not by
  itself mean the findings are scientifically validated.

### Houston-3: register thermal evidence

- The user registers a documented thermal inventory or processed thermal
  surface.
- The UI displays acquisition dates, sensor/product, units, resolution, CRS,
  QA/cloud masking, coverage fraction, and missing-data behavior.
- Land-surface temperature must not be labelled air temperature, exposure, or
  health risk.

### Houston-4: register spectral and cooling layers

- The user registers a Cheeger bottleneck layer and a cooling-access layer,
  or runs the documented reproducible pipeline to create candidates.
- Both layers must identify the same study scope and preserve stable cell IDs.
- Connected components must be reported separately when the thermal mask is
  disconnected. Components must not be bridged with virtual edges or filled
  with synthetic cells.

### Houston-5: register action readiness

- Prefer an original, source-backed action-readiness layer when one exists.
- Otherwise derive action readiness only from aligned graph-cell temperature
  and cooling-access layers using the shared formula.
- The UI labels it as an investigation signal, never as an approved site,
  guaranteed impact, or procurement recommendation.

### Houston-6: validate and release

- The shared onboarding contract rechecks every gate.
- The map manifest resolves all active paths.
- The Node and Python runtimes return equivalent city identity, layer paths,
  counts, truth status, and limitations.
- Asset inclusion is verified from a clean checkout.
- Houston becomes `Ready` only when the declared release level passes.

## Canonical contracts

### City catalog entry

The existing Houston entry remains upload-first until a real package is
validated:

```json
{
  "id": "houston",
  "name": "Houston",
  "requiresUploadedBoundary": true,
  "bundled": false,
  "boundaryCandidates": [],
  "expectedBounds": [-95.85, 29.45, -94.95, 30.15]
}
```

The catalog provides identity, aliases, CRS, expected bounds, and user-facing
description. It must not list a path that has not been validated.

### Map-layer manifest

When Houston has a package, the manifest becomes the only runtime path source:

```json
{
  "schemaVersion": 1,
  "cityId": "houston",
  "boundary": "data/cities/houston/boundary/municipal_boundary.geojson",
  "layers": {
    "cheeger": "data/cities/houston/overlays/cheeger_bottleneck.geojson",
    "coolingAccess": "data/cities/houston/overlays/cooling_access.geojson",
    "actionReadiness": "data/cities/houston/overlays/action_readiness.geojson"
  },
  "thermalMetadata": "data/cities/houston/metadata/thermal_sources.json",
  "reviewOnly": true,
  "releaseStatus": "technically validated, scope-limited; promotion pending"
}
```

The manifest must validate that every path is inside the Houston city root,
exists, has the expected format, and agrees with `cityId`. Candidate packages
may use candidate paths, but their review status must be explicit.

### Artifact catalog

Each registered asset gets a stable artifact ID. The catalog entry includes
kind, description, relative path, source role, and truth limitations. The
artifact catalog is inventory, not a second map configuration system.

### GeoJSON contract

Every active overlay must be a non-empty `FeatureCollection` with:

- valid geometry and finite coordinates;
- stable feature or cell IDs;
- a declared CRS/interchange convention;
- geometry clipped to the municipal study boundary or a documented study
  footprint;
- required numeric score fields with finite values;
- component IDs when component-wise analysis is used; and
- no fabricated features inserted to improve visual density.

Required fields should be validated by role rather than inferred from labels:

| Role | Required semantic fields |
| --- | --- |
| Cheeger | stable ID, component ID, priority, priority class, Fiedler/Cheeger provenance |
| Cooling access | stable ID, component ID where applicable, cooling-access score/class |
| Fiedler partition | stable ID, component ID, Fiedler side, boundary/seam marker if available |
| Action readiness | stable ID, street intervention signal, supporting thermal/access fields |

## Reusable architecture

### Shared services

Houston must use the existing shared services:

- `core/city_onboarding_contract.py` for deterministic readiness;
- `server/cityData.ts` for catalog, artifact, manifest, and registration state;
- `core/city_maps.py` and `server/cityMaps.ts` for manifest-driven map payloads;
- shared `/city-data/:cityId/...` asset serving with path containment;
- shared upload validation and persisted UI registration;
- shared truth status, evidence ledger, and onboarding pipeline components; and
- shared render-contract limits with lazy-loaded full overlays.

### Extension points, not forks

The Houston-specific surface should consist only of:

1. catalog metadata;
2. source and package manifests;
3. Houston artifact records;
4. the canonical map-layer manifest; and
5. validated Houston data files.

No Houston-specific branch should be added to the map renderer, readiness
algorithm, upload endpoint, lazy-loading logic, or evidence ledger.

### Deterministic IDs and cache keys

Feature IDs must be stable across regeneration. Cache keys must include city,
artifact version, source checksum, and processing version. A changed source
or method must invalidate the relevant cache rather than silently reusing an
older layer.

### Bounded initial payload and lazy full assets

The initial map response should use the shared render contract. Full overlays
must be served by manifest-resolved lazy URLs. The API response must expose
full counts separately from bounded preview counts so a sparse preview is not
mistaken for missing data.

## Houston data and validation plan

### Boundary provenance

Use an authoritative municipal Houston source. Before registration, record:

- publisher and direct source URL;
- retrieval timestamp;
- license or usage terms;
- source CRS and promoted WGS84 CRS;
- SHA-256 checksum of the preserved source;
- geometry type and feature count;
- expected bounds check; and
- known jurisdiction limitations, especially city versus county or metro area.

Do not use a county, metropolitan planning region, service area, or hand-drawn
approximation as the municipal boundary.

### Thermal provenance

Prefer source-backed Landsat Collection 2 Level-2 surface-temperature inputs or
another explicitly documented public source. Record scene IDs, acquisition
dates, QA rules, resolution, units, processing version, coverage, and missing
pixels. Preserve raw/source references separately from processed arrays.

The package must report whether thermal coverage is complete, partial, or
component-disconnected inside the boundary. No coverage gap may be silently
interpolated into a citywide result.

### Graph and spectral validation

The graph build must document cell construction, adjacency, weighting,
normalization, connected components, and parameter choices. Run the graph
through at least two reasonable parameter configurations and record whether
the main bottleneck and partition are stable.

If Houston has disconnected thermal components, select the safe default of
component-wise analysis unless an approved gap-treatment policy exists. Do not
report one citywide lambda-two, conductance, or ranking without that policy.

### Cooling-access validation

Define what the cooling-access score means and what it does not mean. If it is
a least-cost or resistance proxy, document the network, sinks, barriers,
travel assumptions, and missing inputs. Do not call it measured access unless
hours, capacity, accessibility, and real network inputs are actually present.

### Action-readiness validation

Action readiness must be reproducible from declared source layers and formula
version. It is an evidence-linked investigation signal. It is not a project
approval, engineering design, health impact forecast, or guaranteed benefit.

## Release levels

| Level | UI status | Capability | Prohibited interpretation |
| --- | --- | --- | --- |
| Houston-0 | Needs local data | Discover city and start onboarding | No local finding |
| Houston-1 | Boundary registered | Inspect municipal scope and register evidence | No complete study claim |
| Houston-2 | Evidence staged | Review source-backed inputs and limitations | No derived citywide ranking |
| Houston-3 | Validated for scoped review | Use aligned, coverage-constrained layers for investigation | No citywide causal or project-approval claim |
| Houston-4 | Ready for full study | Enter the released study workflow | No guarantee of safety, health outcome, or procurement result |
| Houston-5 | Promoted citywide analysis | Use only after approved aggregation, sensitivity, independent comparison, and domain review | No causal claim beyond validated evidence |

The UI should communicate these states with positive but precise language such
as **“Validated for scoped review”** rather than hiding limitations behind a
generic success badge.

## Failure handling and resilience

- Missing manifest: show a neutral upload-first state, never a fallback city.
- Invalid GeoJSON: preserve the rejected upload record and show actionable
  validation errors without activating it.
- Partial registration: keep accepted roles and identify only the next missing
  role; do not reset the whole workflow.
- Stale upload: use checksum and version checks to prevent an older artifact
  from replacing a newer validated artifact silently.
- Lazy-load failure: retain the bounded preview, show the failed layer and
  retry action, and preserve full-count metadata.
- Deployment omission: fail the release gate when a manifest-referenced file
  is not present in the build artifact.
- Cross-runtime mismatch: block promotion if Python and Node disagree on
  city identity, manifest paths, layer counts, or truth status.
- Security: resolve only repo-contained or approved upload paths; never accept
  arbitrary filesystem paths, executable uploads, or unsanitized HTML fields.

## Test strategy

### Unit and contract tests

- catalog identity and Houston alias normalization;
- boundary geometry, bounds, and coordinate validation;
- manifest schema and city-root path containment;
- artifact existence and checksum/provenance checks;
- role-specific GeoJSON fields and finite numeric values;
- connected-component and coverage diagnostics;
- action-readiness derivation alignment;
- deterministic feature IDs and cache invalidation;
- bounded preview versus full lazy asset counts; and
- safe upload-first behavior when any required file is missing.

### Cross-runtime tests

For Houston, compare Python and Node results for:

- city ID and name;
- boundary and manifest paths;
- thermal source count;
- Cheeger, cooling, Fiedler, and action layer counts;
- full versus bounded counts;
- truth status and caution text; and
- readiness status, scope, warnings, and next steps.

### UI and end-to-end tests

Test the complete browser path:

1. Houston appears as upload-first.
2. Boundary upload previews and validates.
3. Refresh restores registration state.
4. Each evidence role reports its own status.
5. The release percentage reaches 100% only after server validation.
6. The map never displays another city's data.
7. Lazy layers load from manifest URLs and expose retry behavior.
8. Review-only language is visible on the map and evidence ledger.

### Deployment tests

Build from a clean checkout and assert that every manifest-referenced asset is
present in the deployment output. Run TypeScript checks, Python contract tests,
web tests, server contract tests, security/path tests, and `git diff --check`.

## Implementation sequence

1. Keep Houston upload-first and add/verify generic contract tests.
2. Obtain and preserve the authoritative boundary source.
3. Add boundary provenance, checksum, geometry QA, and promoted WGS84 copy.
4. Register the Houston boundary in the catalog and artifact inventory.
5. Add `map_layers.json` only after every declared path is real and validated.
6. Register thermal metadata and process only reproducible, source-backed
   inputs.
7. Generate component-wise spectral and cooling candidates without synthetic
   gap filling.
8. Add Fiedler partition and Cheeger seam artifacts when the analysis produces
   them, keeping full partition and seam semantics distinct.
9. Add or derive action readiness from aligned inputs.
10. Run Python/Node/UI/deployment contracts from a clean checkout.
11. Mark Houston **Validated for scoped review** only when all scoped gates
    pass.
12. Promote to **Ready for full study** or **Promoted citywide analysis** only
    after the separate scientific and domain-review gates pass.

## Maintainer acceptance checklist

- [ ] Houston remains upload-first until a real boundary is registered.
- [ ] Authoritative boundary source, URL, date, license, CRS, checksum, and
  jurisdiction are recorded.
- [ ] Boundary geometry passes structural, bounds, and coordinate validation.
- [ ] Catalog and artifact catalog contain only real, validated paths.
- [ ] Canonical `map_layers.json` exists and all paths remain inside the
  Houston city root.
- [ ] Thermal metadata identifies source, scenes/dates, units, resolution,
  QA, processing version, coverage, and limitations.
- [ ] Every active GeoJSON is non-empty, valid, stable-ID, boundary-clipped,
  and role-contract compliant.
- [ ] Component counts, coverage, and disconnected pixels are reported.
- [ ] No synthetic cells or virtual edges were added to improve connectivity.
- [ ] Action readiness is explicit or deterministically derived from aligned
  inputs.
- [ ] Candidate and promoted artifacts are stored separately and labelled.
- [ ] Python and Node readiness/map contracts agree.
- [ ] UI upload state survives refresh and restart as designed.
- [ ] Bounded and lazy-loaded layers expose accurate counts.
- [ ] Security/path containment tests pass.
- [ ] Clean-checkout production build includes every manifest asset.
- [ ] The UI shows precise, encouraging scope language.
- [ ] Domain review, sensitivity analysis, and promotion approval are recorded
  before any citywide conclusion is presented.

## Definition of done

Houston is **fully integrated for scoped review** when the UI can onboard or
open the city, display the registered boundary and every released evidence
layer, show provenance and limitations, restore registration state, pass the
shared Python and Node contracts, pass the UI and security tests, and build
from a clean checkout with all manifest assets present.

Houston is **promoted for citywide analysis** only when the package also has a
documented aggregation or gap-treatment policy, stable sensitivity results,
independent evidence comparison, local/domain review, and an approved release
record. Those stronger claims must never be inferred from successful file
upload or automated schema validation alone.
