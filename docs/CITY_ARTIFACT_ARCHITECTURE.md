# Generic city artifact architecture

The city package is a contract-driven plug-in. A new city should not require a
new branch in a runtime service or a new frontend component.

## One source of truth

`data/cities/{city}/metadata/map_layers.json` declares only artifacts that are
actually released. The keyed `layers` object uses these roles:

`cheeger`, `coolingAccess`, `actionReadiness`, `graphCoolingAccess`,
`fiedlerPartition`, and `observedHeat`.

`core/city_artifact_contract.py` is the single adapter for reading that
manifest. It normalizes legacy descriptors for compatibility, resolves paths
inside the city root, validates non-empty GeoJSON, and computes capabilities
from registered files. It never infers a layer from a filename, a package
default, or another city.

## Honest release states

The runtime reports capabilities independently:

- `boundary`: a registered boundary exists.
- `thermal`: thermal metadata and source artifacts exist.
- `spectral`: both Cheeger and cooling-access layers are registered.
- `actionReadiness`: an explicit action layer or an aligned graph/cooling pair
  is registered.

Missing capabilities remain missing. Review-only candidate layers are visible
as scoped evidence and are never described as citywide production surfaces.

## Metadata completeness

The city profile response also carries `metadataStatus` for population,
baseline heat, and canopy coverage. Each field is either `registered`,
`user_supplied`, or `unavailable` with a human-readable reason. The UI must
render the value from the profile and the reason for any non-registered field;
it must never substitute zero, a generic temperature, or a value from another
city. If the API is temporarily unavailable, the browser may use the bundled
canonical catalog as a read-only fallback while preserving the same status
semantics.
Legacy thermal packages are kept readable through an explicit compatibility
mode and carry a warning until they are re-promoted through the checksum-bound
thermal contract.

## Onboarding and deployment gates

Run these before publishing:

```bash
make validate-city-artifacts
make validate-all-city-release-states
```

The first command checks every registered path and layer payload. The second
checks the release state and capability contract for every catalog city. Both
fail closed on missing or out-of-scope files, while still reporting optional
capabilities honestly.

The city initializer creates the canonical manifest shape. Analysis builders
remain reusable: they write candidate artifacts, and only a promotion
transaction may add them to the active manifest.
