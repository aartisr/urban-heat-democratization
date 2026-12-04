# Los Angeles onboarding plan

Los Angeles is an upload-first city. The platform must not call it bundled,
ready, or fully integrated until the same evidence gates used by Boston, New
York City, and Chicago pass against a real Los Angeles package.

## Current status (2026-12-03)

Los Angeles has a verified official municipal boundary and a registered,
source-backed observed-derived Landsat thermal candidate. The candidate is a
three-scene summer 2024 median with 99.765% valid coverage inside the
municipal boundary. It remains explicitly non-promoted and carries the
land-surface-temperature, date-window, and QA limitations in its metadata.

Current readiness is:

- Boundary: ready.
- Thermal metadata and candidate array: ready for inspection, not a complete
  city package.
- Spectral bottleneck and cooling-access overlays: candidate artifacts generated;
  automated technical contract passes; local/domain review and promotion gate
  pending.
- Action readiness: deterministic candidate generated from aligned thermal and
  cooling candidates; all candidate layers are now visible in the review map;
  local/domain review and promotion gate pending.
- Action readiness: pending.
- Full study readiness: not ready; LA remains upload-first.

## Release objective

Create a reproducible Los Angeles city package that can be opened from the
Cities UI, inspected through the same onboarding pipeline, and promoted only
when boundary, thermal, spectral, action-readiness, provenance, and deployment
checks all pass.

The implementation is deliberately city-neutral: the city catalog supplies
identity, the map-layer manifest supplies registered geography, the package
manifest supplies provenance, and the shared onboarding contract computes
readiness. No Los Angeles-specific branching should be added to the UI or API.

## User flow

1. Open **Cities** and select **Los Angeles**.
2. Confirm the card says **Needs local data** and choose **Start onboarding**.
3. Upload one authoritative municipal boundary GeoJSON.
4. Review the boundary preview, feature count, geometry type, and coordinate
   extent; save only after validation succeeds.
5. Use the same city pipeline to verify identity, geographic envelope, and
   boundary registration.
6. Register the evidence package and its provenance metadata.
7. Upload or register the thermal input package.
8. Upload or register the bottleneck and cooling-access GeoJSON layers.
9. Register either an explicit action-readiness GeoJSON layer or the aligned
   graph-cell and cooling-access sources needed for deterministic derivation.
10. Re-run the pipeline and trust audit. The release gate remains held until
    every required check is ready.

The UI must show partial progress honestly. A boundary upload does not imply
thermal evidence, spectral evidence, action readiness, or a full study.

## Required package structure

```text
data/cities/los-angeles/
├── boundary/
│   └── municipal_boundary.geojson
├── metadata/
│   ├── map_layers.json
│   ├── package_manifest.json
│   ├── source_manifest.json
│   └── thermal_sources.json
├── overlays/
│   ├── cheeger_bottleneck.geojson
│   ├── cooling_access.geojson
│   └── action_readiness.geojson       # explicit, or use aligned graph sources
├── thermal/
│   └── processed/                      # only registered, release-ready arrays
└── guides/
    └── study_guide.md
```

`map_layers.json` is the geographic source-of-truth. It must declare the
boundary, Cheeger layer, cooling-access layer, thermal metadata, and either an
explicit action-readiness layer or both aligned graph-cell and cooling-access
layers. All paths must stay inside `data/cities/los-angeles/`.

## Evidence requirements

### Boundary

- Prefer an official City of Los Angeles or Los Angeles County source, with the
  jurisdiction clearly documented.
- Record publisher, URL, retrieval date, CRS, license, and SHA-256 hash.
- Confirm the geometry is the intended municipal study boundary, not the
  county, metro area, service area, or a dissolved planning region.
- Validate geometry, non-empty features, finite coordinates, and expected
  bounds before registration.

### Thermal

- Use source-backed Landsat Collection 2 Level-2 surface-temperature inputs or
  another explicitly documented source.
- Record scene IDs, acquisition dates, QA/masking rules, resolution, units,
  coverage, and processing version.
- Label the result as observed-derived land-surface temperature. It is not air
  temperature, personal exposure, or a live sensor feed.
- Keep candidate arrays outside the promoted package until QA and provenance
  review are complete.

### Spectral overlays

- Produce boundary-clipped Cheeger bottleneck and cooling-access GeoJSON layers
  from the same declared analysis package.
- Preserve stable feature IDs and required numeric score fields.
- Document graph construction, connected components, normalization, and any
  unavailable pixels or cells.
- Do not fill missing geography with synthetic cells.

### Action readiness

- Prefer an original registered action-readiness artifact when one exists.
- Otherwise derive it only from aligned graph-cell temperature and
  cooling-access sources using the shared documented formula.
- Mark it as a derived investigation signal, not a project site, forecast, or
  approved intervention.
- Never densify, resample, or invent action cells to make Los Angeles look like
  another city.

## Readiness gates

Los Angeles remains `upload_first` until all of these are true:

- Catalog identity, CRS, aliases, and expected bounds are valid.
- Boundary exists, is readable, and passes geometry validation.
- Package manifest and source manifest are valid and reproducible.
- Thermal metadata exists and every referenced release file is present and
  tracked for deployment.
- Cheeger and cooling-access overlays are valid FeatureCollections with usable
  geometry and score fields.
- Action readiness is explicit or deterministically derivable from aligned
  sources.
- All registered assets pass the deploy-asset release gate and Vercel include
  rules.
- Trust audit and limitations are visible in the UI.

Only then may the city directory change from **Needs local data** to **Ready**.

## Implementation checklist

- [x] Los Angeles catalog preset is present and explicitly marked upload-first.
- [x] Los Angeles starter appears in the shared Cities onboarding UI.
- [x] Boundary upload uses the shared validation and preview flow.
- [x] Data registration uses the shared four-role upload contract.
- [x] Readiness is computed by the generic onboarding contract.
- [x] Deployment asset validation is catalog-driven and reusable.
- [x] Obtain and review the authoritative Los Angeles boundary source.
- [x] Register the thermal candidate and provenance metadata.
- [x] Generate and QA component-level spectral overlay candidates.
- [x] Run the reusable candidate validator for geometry, scope, fields, and
  non-promotion.
- [x] Derive the action-readiness candidate from aligned thermal and
  cooling-access candidates.
- [x] Surface candidate evidence in the shared onboarding UI without promoting
  it into active production layers.
- [x] Integrate thermal, Cheeger, cooling-access, and action-readiness
  candidates into the review-only map payload.
- [ ] Review and promote the spectral overlays as registered production layers.
- [ ] Register action readiness and verify aligned geometry.
- [ ] Run the full release and deployment checks before promotion.

## Definition of done

Los Angeles is fully onboarded only when the UI can open the city, display the
registered boundary and all released evidence layers, show the source and
limitations for each layer, pass the server onboarding contract, pass the
cross-runtime contract, and pass the deployment asset gate from a clean
checkout.
