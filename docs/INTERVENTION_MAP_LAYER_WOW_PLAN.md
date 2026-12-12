# Intervention Map Layer — Exact-Grid, High-Trust UX Plan

Status: implementation complete; validation complete; human usability targets require field measurement
Owner: scenario-map-comparison / city-atlas  
Scope: all cities and all scenario-capable action-readiness packages

Implementation progress: the comparison API now carries a bounded, city-scoped action-readiness GeoJSON layer; scenario actions normalize and join to exact feature IDs; exact polygons render as a separate toggleable intervention layer; bounds-only fallback is explicitly labeled rather than presented as exact geography; the action rail now focuses zones, supports map-to-action selection, and opens a compact evidence card with target, score, influence, and limitations; the city atlas now renders the selected budget scenario’s matched action-readiness cells as its own scenario-grid layer; atlas grid cells now expose hover/click explanations with action, target, score, and the non-project-site boundary; the atlas scenario panel now reports exact matched-cell counts with a direct “Show on atlas” action; the empty-layer regression is fixed with exact-ID matching plus validated same-city target-bounds overlap fallback, including disclosure of the match method; legacy saved scenarios now obtain a read-only current spatial preview so historical snapshots do not silently disable atlas placement; spatial joining is centralized in a pure, city-agnostic resolver with bounded fan-out and diagnostics for missing lineage, invalid bounds, no matches, exact matches, overlap fallback, invalid source geometry, and duplicate source IDs; high-vertex boundary masking is compiled through NumPy so map requests remain responsive across cities; the atlas registers the scenario GeoJSON source before its layers, preventing MapLibre from rejecting the overlay during initialization; each matched action receives a separate numbered marker layer at the deterministic center of its matched evidence-cell envelope with hover/click explanation and cell-count provenance; spatially eligible actions that lack an exact cell in the bounded atlas payload remain visible as clearly labeled bounds-only markers, keeping action counts consistent with the scenario comparison view; and the atlas now selects a spatially eligible scenario by default while retaining legacy records for auditability, and updates polygon and marker sources independently during map lifecycle refreshes. Regression tests cover exact IDs, regenerated IDs, invalid or missing lineage, non-overlapping geometry, duplicate IDs, invalid geometry, source/layer registration order, exact and bounds-only action-marker placement, canonical spatial scenario selection, independent source updates, and high-vertex city payloads.

## 1. Product promise

When a user sees an intervention in the scenario ledger, they should be able to answer three questions without hunting:

1. **Where is the evidence pointing?**
2. **Why is this intervention associated with that area?**
3. **What is still unknown or not approved?**

The map should therefore show the exact action-readiness grid cells that contributed to the scenario—not a decorative citywide fill, an invented point, or a rectangle that merely encloses a target.

The experience should feel like a calm, premium planning instrument: spatially precise, visually memorable, fast on mobile, and honest about the difference between an evidence-backed investigation area and a future project site.

## 2. Design inspiration and the reusable lessons

These references are not templates to copy. They are the source of specific interaction patterns to adapt:

1. [Mapbox interactive storytelling](https://labs.mapbox.com/scrollytelling/scrollytelling.html) — coordinated camera, layer, and narrative state.
2. [Mapbox demos and projects](https://docs.mapbox.com/resources/demos-and-projects/) — custom map layers that respond to a guided story.
3. [ArcGIS StoryMaps guided map tours](https://storymaps.arcgis.com/collections/dd4c2e6d5c2a40dd98e881f6ba616605?item=12) — progressive disclosure and one-place-at-a-time focus.
4. [ArcGIS StoryMaps express maps](https://storymaps.arcgis.com/stories/3dac3a051c2e40929a327619315d44d1) — annotations, popups, and spatial context that help non-specialists read a map.
5. [ArcGIS StoryMaps custom themes](https://storymaps.arcgis.com/stories/e758c2255eff4a9c97bebf22b02a95fb) — visual language that connects labels, legend, and geography.
6. [Flourish examples](https://flourish.studio/examples/) — direct manipulation, small multiples, and making complex datasets explorable without overwhelming the first view.
7. [Observable Plot interactions](https://observablehq.github.io/plot/features/interactions) — details on demand, linked selection, zoom, and filter states.
8. [Our World in Data visualization redesign](https://ourworldindata.org/redesigning-our-interactive-data-visualizations) — one dataset available as map, chart, and table with consistent controls.
9. [Bloomberg Visual Data](https://bloomberg.com/visual-data/) — editorial hierarchy, restrained motion, and a strong “what changed?” focus.
10. [The New York Times / Mapbox mapping work](https://www.mapbox.com/showcase/the-new-york-times) — high-legibility geography, contextual basemaps, and interaction that guides attention instead of competing with the data.

The combined design principle is: **make the first state obvious, the next action easy, and every claim inspectable.**

## Completion record

The implementation slices in this plan are complete for the current atlas and scenario-capable city packages. The production path is now contract-driven: scenario selection, spatial joining, exact-grid rendering, bounds-only fallback, action markers, hover/click evidence, and scenario comparison all consume the same normalized city-scoped spatial contract. The baseline comparison intentionally excludes intervention markers; intervention geometry is rendered only in the modeled scenario/atlas layer. The ledger and map now share a funded-whole-unit rule: an action with an allocated envelope below its unit cost is labeled “Not funded at this budget” and is excluded from active intervention geometry.

Validation completed on 2026-12-11:

- 113 web unit tests passed across 26 test files.
- 38 responsive/map E2E tests passed across desktop, tablet, and compact-phone projects, including map navigation and freeze protection.
- 3 gallery E2E tests passed, including scenario comparison and documentation screenshot capture.
- TypeScript no-emit validation passed.
- Static city-output validation passed for all registered map manifests.
- Performance budgets passed: application CSS 278.8 KiB raw / 55.4 KiB gzip, lazy map runtime 1085.4 KiB, and all configured route/image budgets within limits.
- The gallery test contract was corrected to follow the current accessible UI: city selection precedes map loading, city-directory links use their shared “Open city” label, and screenshot fixtures do not assert action geometry when the fixture intentionally contains none.

Not claimed by automated validation: the 90% usability target, the under-10-second comprehension target, and “wow” preference. Those require moderated or unmoderated user research with representative desktop, tablet, and mobile participants. The implementation is ready for that measurement; no human outcome is inferred from passing code tests.

## 3. Current gap and architectural correction

### Current behavior

- The scenario comparison receives `ScenarioAction.targetBounds` and currently renders an outline rectangle.
- The city atlas already has an action-readiness GeoJSON source with feature identifiers and action-readiness fields.
- The scenario and atlas therefore have the evidence needed for a precise join, but they do not yet share one canonical spatial selection model.
- A rectangle is useful as a coarse overview, but it cannot communicate which exact cells were selected, how many cells contributed, or whether the action is supported across one component or several.

### Target architecture

Introduce a shared, versioned **InterventionSpatialSelection** contract:

```ts
type InterventionSpatialSelection = {
  actionId: string;
  interventionId: string;
  targetIds: string[];
  componentIds: string[];
  sourceLayer: "action-readiness";
  sourceArtifactId: string;
  sourceChecksum: string;
  evidenceMode: "spectral_action_readiness";
  selectionRule: string;
  selectedCellCount: number;
  geometryStatus: "exact_cells" | "bounds_only" | "unmapped";
  bounds?: [number, number, number, number] | null;
  limitations: string[];
};
```

Rules:

- `targetIds` are the primary map join. `targetBounds` is never the authoritative geometry.
- The source action-readiness feature ID resolver must accept the existing `cellId`, `cell_id`, `targetId`, and `gridId` conventions and normalize them once at the API boundary.
- Every exact cell must be from the selected city’s registered action-readiness artifact and checksum.
- A missing or mismatched target ID produces an explicit `unmapped` state; it never silently falls back to another city or to a citywide shape.
- `bounds_only` is permitted only as a clearly labeled degraded overview state and cannot be presented as exact cells.
- Generic benchmark actions remain visible in the ledger but cannot acquire exact-grid styling without spectral/action-readiness evidence.

## 4. The “wow” experience

### 4.1 First view: a composed intervention layer

Add an **Intervention plan** layer switch beside the existing priority and cooling-access controls. When enabled:

- exact contributing grid cells receive a soft translucent tint;
- each intervention gets a distinct, color-blind-safe accent;
- cell outlines remain visible so users can see the actual grid rather than a smooth invented surface;
- selected cells receive a luminous but restrained focus ring;
- non-selected cells dim slightly, never disappear;
- the map title changes to “Where the scenario is looking”;
- a compact disclosure reads: “Evidence-backed investigation cells — not approved project sites.”

The visual should feel like a constellation of evidence cells, not a heatmap painted over the city.

### 4.2 Linked action rail

Place a responsive action rail adjacent to the map on desktop and as a bottom sheet on mobile. Each action row contains:

- ordinal marker matching the map;
- intervention name;
- cell count;
- evidence state: `Exact cells`, `Bounds only`, or `Not mappable`;
- one-line influence summary;
- disclosure icon for “Why here?”

Selecting a row filters and focuses the exact cells for that action. Selecting a cell highlights its owning action row and opens a compact evidence card.

### 4.3 Evidence card, not tooltip overload

Use a three-level interaction model:

1. **At a glance:** action name, priority, cell count, and evidence badge.
2. **On hover/focus:** a small map callout with the cell’s label and action relationship.
3. **On click/tap:** a durable side-panel card with:
   - `Why this cell`;
   - Action Readiness score and contributing fields;
   - spectral component and target ID;
   - allocation relationship;
   - source artifact and capture date;
   - “What this does not mean” boundary statement;
   - next review step.

This preserves zero-cognitive-overload defaults while making the calculation inspectable for an expert.

### 4.4 Guided “follow the evidence” mode

Add an optional guided mode, not an auto-playing animation:

- “Start with the strongest signal” focuses the highest-ranked action.
- “Next area” walks through action groups in deterministic priority order.
- Camera movement is short, interruptible, and respects reduced-motion preferences.
- The action rail, map, and scenario ledger stay synchronized.
- A progress indicator says `2 of 6 intervention signals`, never implying project completion.

This borrows the best part of scrollytelling—guided attention—without turning a planning tool into a cinematic distraction.

## 5. Exact-grid data flow

### Step A — Normalize the action-readiness artifact

Create a reusable resolver in the shared map domain:

```ts
resolveActionReadinessFeatures({
  cityId,
  sourceArtifactId,
  sourceChecksum,
  features,
  targetIds,
})
```

It returns a typed feature index keyed by normalized target ID and reports:

- matched IDs;
- missing IDs;
- duplicate IDs;
- invalid geometries;
- cross-city or checksum mismatches;
- feature count and component coverage.

### Step B — Return geometry references with the scenario

The scenario preview/create response should include `spatialSelection` per action or in a normalized `spatialSelections` collection. It should not require the frontend to infer cells from a bounding box.

### Step C — Join to the city map package

The city map payload should expose a canonical `actionReadinessZones` collection, or a stable source reference plus the exact feature index needed for the selected scenario. The scenario map comparison and city atlas must use the same resolver and normalized IDs.

### Step D — Render exact cells first

Rendering priority:

1. exact action-readiness cells;
2. explicit `bounds_only` degraded state;
3. unmapped disclosure.

Never render a rectangle while labeling it as an exact intervention area.

## 6. Component design

Create reusable components with no city-specific branches:

- `InterventionLayerController` — visibility, selected action, selected cell, guided mode.
- `InterventionGridLayer` — exact cell fill/outline rendering.
- `InterventionActionRail` — desktop rail and mobile bottom-sheet content.
- `InterventionEvidenceCard` — evidence explanation and limitations.
- `InterventionLegend` — action colors, cell count, geometry status.
- `InterventionSpatialResolver` — pure normalization, matching, and diagnostics.
- `InterventionCameraController` — fit, focus, reset, reduced-motion behavior.
- `InterventionExport` — export selected action/cell evidence with source lineage.

Each component receives normalized data and callbacks. None reads a city ID to decide behavior.

## 7. Visual system

Use a semantic palette, not arbitrary colors:

- intervention identity: six rotating accent colors with tested contrast;
- selected state: dark outline plus halo;
- exact-cell state: filled cell with visible stroke;
- unavailable state: neutral dashed outline and explicit label;
- base evidence: lower-saturation neutral/warm scale;
- cooling-access context: blue reserved only for that separate layer.

Keep labels out of dense cells by default. Use numbered markers and the action rail to preserve legibility. At high zoom, allow cell labels; at low zoom, aggregate counts rather than rendering unreadable text.

## 8. Responsive behavior

### Desktop

- map takes 65–70% of the content width;
- action rail occupies the remaining column;
- rail remains visible while the map pans;
- evidence card opens without changing the map camera unless requested.

### Tablet

- map first, collapsible action rail second;
- selected action summary docks below the map;
- touch targets at least 44px.

### Mobile

- map is full-width and retains a minimum usable height;
- action rail becomes a swipeable bottom sheet with a visible grab handle;
- selected action opens a full-width evidence sheet;
- no hover-only information;
- controls remain reachable with one hand;
- exact-cell count and evidence status remain visible without opening the sheet.

## 9. Performance and resilience

- Keep one normalized feature index per city/artifact in memory; do not reparse GeoJSON for every action.
- Use MapLibre source/layer updates for the atlas and a shared lightweight canvas/SVG adapter only where comparison maps require it.
- Use feature-state for hover/selection instead of rebuilding all GeoJSON.
- Aggregate at low zoom and progressively reveal exact cells as the camera resolves.
- Keep the first paint independent of optional street tiles.
- Cap interactive feature counts with an explicit `displayFeatureLimit` and expose full-count metadata.
- Cache the normalized index by `{cityId, artifactId, checksum}`.
- Treat malformed geometry, missing target IDs, and checksum drift as structured diagnostics, not runtime exceptions.
- Add a release smoke test that loads every registered city, every promoted scenario package, and every action-readiness layer.

## 10. Accessibility and trust

- Every visual state has a text equivalent.
- Color is never the only channel: use number, label, pattern, and evidence badge.
- Map selection is keyboard reachable through the action rail and cell list.
- Screen readers receive “Action 2, cool roofs, 14 exact investigation cells.”
- Respect `prefers-reduced-motion`.
- Announce degraded states: “This action has bounds but no exact cells; no installation location is inferred.”
- Show provenance and limitations beside the decision, not buried in a methodology page.

## 11. Implementation sequence

### Slice 1 — Contract and resolver

- Add the normalized spatial-selection type.
- Normalize action-readiness feature IDs at the API boundary.
- Add exact-match, duplicate, invalid-geometry, and checksum diagnostics.
- Add fixtures for Boston, London, Tokyo, and a review-only city.

### Slice 2 — Exact-grid rendering

- Add `actionReadinessZones` to the city map contract.
- Render exact cells in the atlas and comparison maps.
- Preserve the existing rectangle only as a labeled degraded fallback.
- Add feature count and component coverage to the layer metadata.

### Slice 3 — Linked action rail

- Connect ledger row → action rail → map cells → evidence card.
- Add stable focus and selection behavior.
- Add mobile bottom-sheet behavior.

### Slice 4 — Evidence UX

- Implement the three-level glance/hover/click information model.
- Add “Why here?” and “What this does not mean” content.
- Add source artifact, checksum, rule version, and capture date.

### Slice 5 — Guided exploration

- Add manual “Follow the evidence” mode.
- Add deterministic focus order and interruptible camera transitions.
- Add reduced-motion and keyboard support.

### Slice 6 — Hardening and rollout

- Add visual regression screenshots at desktop, tablet, and mobile widths.
- Add map-layer smoke tests for every registered city.
- Add performance budgets and feature-count diagnostics.
- Release for one reference city, compare to existing atlas behavior, then enable for all cities.

## 12. Acceptance criteria

The work is complete when:

- every exact-grid action has a stable target-ID join to the selected city’s registered action-readiness artifact;
- the map shows actual source cells, not only rectangles, for every matched action;
- missing or invalid geometry is visible as an honest degraded state;
- clicking an action row, a map cell, or a ledger line keeps all three surfaces synchronized;
- users can understand the relationship in under 10 seconds without opening documentation;
- the full evidence explanation is available in one click/tap;
- no action is presented as an approved project site or implementation footprint;
- all cities use the same components, resolver, and contract;
- mobile, keyboard, reduced-motion, and screen-reader paths are complete;
- the atlas remains usable when optional basemap tiles, one action, or one city artifact is unavailable;
- build, unit, integration, accessibility, visual, and performance checks pass before promotion.

## 13. Success metrics

- 90%+ of users can identify where an action is looking without help in usability testing.
- 90%+ can distinguish an evidence cell from an approved project site.
- Median map interaction response under 100ms for selection and under 250ms for focus transitions on supported devices.
- No increase in atlas load failures or city-specific fallback errors.
- 100% of promoted spatial actions report matched exact-cell counts or an explicit reason they are unmapped.
- Zero cross-city feature joins in automated validation.

## 14. Honest boundaries

This layer will show where the evidence supports investigation and how that evidence connects to the scenario. It will not claim ownership, feasibility, permitting, community approval, procurement, implementation, or measured cooling. Exact geography improves transparency; it does not turn a modeled priority into a guaranteed intervention outcome.
