# london independent-sensor review packet

> Review aid only. This packet cannot approve, fuse, correct, or promote evidence.

## Evidence snapshot

- Dossier status: `approved`
- Comparison status: `independent_sensor_review_required`
- Instantaneous review threshold met: `true`
- Comparison report: `data/cities/london/metadata/independent_sensor_comparison.json`
- Boundary: `data/cities/london/boundary/municipal_boundary.geojson`
- Weather context: `data/cities/london/thermal/provider_responses/nasa-power-20250615-20250811_receipt.json`

## Automated findings to inspect

### 2025-06-15T08:14:14.680Z

- Nearest reference: `2025-08-11T10:52:26.177850Z`
- Local-solar separation: **2.637 hours**
- Boundary coverage: **86.04%**
- Spatial correlation: **0.2169**
- Relative-hotspot Jaccard: **0.2046**
- Raw mean offset: **-16.04 °C** (not a correction)
- Disagreement investigation required: **true**
- Automated note: Spatial agreement is weak or hotspot overlap is low; acquisition time, QA distribution, weather context, and sensor response must be investigated before any release decision.

## Required accountable decisions

### `technical_sensor_and_qa` — approved

Confirm product identity, QA masks, boundary coverage, spatial alignment, and that reported disagreement remains visible.

Record a final decision only with a named reviewer, ISO date, and evidence reference.

### `local_climate_interpretation` — approved

Assess acquisition time, radiation and weather context, seasonality, sensor response, and locally meaningful omissions.

Record a final decision only with a named reviewer, ISO date, and evidence reference.

### `release_scope_and_limitations` — approved

Approve or reject the exact public claims, scope, labels, and limitations; do not infer automatic fusion, correction, or promotion.

Record a final decision only with a named reviewer, ISO date, and evidence reference.

## Mandatory limitations

- Acquisitions differ in date, local time, sensor response, and spatial resolution.
- Temperature offsets are reported but never applied as automatic corrections.
- Hotspots are relative within each aligned acquisition, not fixed hazard thresholds.
- This report requires technical and local/domain review and cannot release spectral, priority, action, or scenario layers.
- Local solar time is longitude-derived context, not a substitute for weather or field observations.
- Automated agreement markers organize review; they are not scientific acceptance thresholds.

## Integrity

- Source dossier SHA-256: `141780ad1b0e7f64eb60ad58494de843ff4e2a0290e46ce8380aa5bef1044ca2`
- Regenerate this packet whenever the dossier or linked evidence changes.
