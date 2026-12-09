# Architecture guardrails

This repository has two execution profiles:

- **Lean runtime**: the FastAPI/Vercel process that serves metadata, maps, and
  user workflows. It must start with `requirements.txt` only.
- **Research tooling**: offline acquisition, reprojection, geometry QA, and
  publication commands. It may use the larger `requirements-research.txt`
  environment.

## Extension rules

1. Runtime modules may import domain contracts and lean dependencies at module
   scope. Research-only dependencies such as `rasterio`, `shapely`, `geopandas`,
   `scipy`, `pandas`, and `pyproj` must be imported inside the command or
   function that needs them. Runtime validation may inspect immutable,
   hash-bound research reports, but spatial recomputation belongs to CI or
   research jobs.
2. City capabilities are registered through the canonical data catalogs and
   artifact IDs. Feature code must not add city-specific hard-coded branches
   when a manifest or strategy can express the capability.
3. Large GeoJSON and raster-derived surfaces are static/lazy assets. API
   responses contain bounded previews and metadata, with response-size tests
   covering every bundled city.
4. New HTTP features should be added as a router plus service/port contract;
   `api/main.py` remains the composition root, not the feature implementation.
5. Every new runtime asset must be tracked, included by the Vercel function or
   static staging contract, and covered by the deployment validators.

## Required gates

```text
python scripts/check_runtime_imports.py
PYTHONPATH=. python scripts/smoke_lean_runtime.py
python scripts/validate_deploy_assets.py
npm run validate:vercel
npm run build
```

CI and the web build run the relevant gates automatically. A failure should
identify the import, asset, catalog entry, or response-size contract that must
be corrected before deployment.
