"""Keep the one-command standalone web development setup API-capable."""

import json
from pathlib import Path
import subprocess
import sys

from core.city_release_contract import validate_city_release_state


def test_web_dev_starts_api_capable_runner_and_vite_proxies_api():
    root = Path(__file__).parents[1]
    package = json.loads((root / "web/package.json").read_text())
    vite = (root / "web/vite.config.ts").read_text()
    runner = (root / "scripts/dev-python.mjs").read_text()

    assert package["scripts"]["dev"] == "node ../scripts/dev-python.mjs"
    assert '"/api"' in vite
    assert "function localApiProxyTarget" in vite
    assert "UHD_ALLOW_REMOTE_DEV_API" in vite
    assert 'target: localApiProxyTarget()' in vite
    assert '"--port", String(apiPort)' in runner
    assert '"--host", "0.0.0.0"' in runner
    assert "prepare-pwa.mjs" in runner


def test_local_browser_api_base_cannot_bypass_the_local_proxy():
    api = (Path(__file__).parents[1] / "web/src/lib/api.ts").read_text()
    assert 'const API_BASE_URL = import.meta.env.DEV ? "/api"' in api
    assert "configuredApiBaseUrl" in api


def test_local_python_map_route_keeps_full_layers_and_serverless_route_is_bounded():
    api = (Path(__file__).parents[1] / "api/main.py").read_text()
    assert "loader = city_map_http_payload if is_serverless_runtime() else city_map_payload" in api
    assert "payload = await run_in_threadpool(loader, city_id)" in api


def test_pwa_warmup_never_calls_serverless_api_endpoints():
    pwa = (Path(__file__).parents[1] / "web/src/lib/pwa.ts").read_text()
    assert "WORKBENCH_API_URLS" not in pwa
    assert "warmUrlBatch(WORKBENCH_API_URLS" not in pwa
    assert "Never warm API URLs here" in pwa


def test_city_detail_does_not_poll_unavailable_live_thermal():
    detail = (Path(__file__).parents[1] / "web/src/routes/city-detail.tsx").read_text()
    assert "if (!payload?.autoRefreshEnabled) {\n        return false;" in detail
    assert "refetchOnWindowFocus: false" in detail


def test_python_api_installs_only_one_low_cpu_gzip_layer():
    root = Path(__file__).parents[1]
    api = (root / "api/main.py").read_text()
    middleware = (root / "api/http_middleware.py").read_text()
    assert "GZipMiddleware" not in api
    assert "compresslevel=1" in middleware


def test_http_middleware_edge_caches_only_public_deterministic_reads():
    middleware = (Path(__file__).parents[1] / "api/http_middleware.py").read_text()
    assert "s-maxage=300" in middleware
    assert '"/live-thermal"' in middleware
    assert '"/data-registration"' in middleware
    assert 'request.method not in {"GET", "HEAD"}' in middleware


def test_vercel_upload_excludes_scientific_intermediates():
    ignore = (Path(__file__).parents[1] / ".vercelignore").read_text()
    assert "data/cities/**/thermal/**/*.hdf" in ignore
    assert "data/cities/**/thermal/**/*.npy" in ignore
    assert "data/cities/**/thermal/**/raw/**" in ignore
    assert "data/cities/**/thermal/**/processed/**" in ignore


def test_pwa_stages_selected_layers_instead_of_every_catalog_artifact():
    script = (Path(__file__).parents[1] / "web/scripts/prepare-pwa.mjs").read_text()
    assert "selectedCatalogPaths" in script
    assert "for (const artifact of catalogArtifacts)" not in script
    assert "Copy only the small set of paths selected" in script


def test_static_deployment_has_a_size_and_scientific_file_guard():
    script = (Path(__file__).parents[1] / "scripts/check_static_deployment_size.mjs").read_text()
    assert "UHD_MAX_STATIC_DEPLOYMENT_BYTES" in script
    assert '".hdf"' in script
    assert "totalBytes > maxBytes" in script


def test_scenario_spatial_catalog_is_explicitly_in_the_vercel_runtime_contract():
    root = Path(__file__).parents[1]
    vercel = json.loads((root / "vercel.json").read_text())
    include_files = vercel["functions"]["api/main.py"]["includeFiles"]
    assert "data/scenario_spatial_catalog.json" in include_files
    validator = (root / "scripts/validate_vercel_runtime_assets.mjs").read_text()
    assert '"data/scenario_spatial_catalog.json"' in validator


def test_vercel_build_runs_the_runtime_asset_guard_before_vite():
    root = Path(__file__).parents[1]
    package = json.loads((root / "web/package.json").read_text())
    assert "validate_vercel_runtime_assets.mjs" in package["scripts"]["pwa:prepare"]
    root_package = json.loads((root / "package.json").read_text())
    assert "predeploy:check" in root_package["scripts"]
    assert "validate:vercel" in root_package["scripts"]["predeploy:check"]


def test_app_shell_exposes_hierarchical_current_location_not_only_a_highlight():
    root = Path(__file__).parents[1]
    router = (root / "web/src/router.tsx").read_text()
    styles = (root / "web/src/styles.css").read_text()

    assert 'aria-label="Breadcrumb"' in router
    assert '<nav className="app-main-breadcrumbs"' in router
    assert "<ol>" in router
    assert 'aria-current={index === currentView.trail.length - 1 ? "page" : undefined}' in router
    assert 'trail: ["Cities", formatRouteSegment(cityId), "City Atlas"]' in router
    assert ".app-main-breadcrumbs" in styles


def test_heat_sink_map_explains_boundary_cells_and_selection_marker():
    root = Path(__file__).parents[1]
    component = (root / "web/src/components/HeatSinkAnalysis.tsx").read_text()
    assert "large outline is the study boundary" in component
    assert "Each clearly outlined colored square is one modeled spectral cell" in component
    assert "white circle marks the selected top-ranked cell" in component


def test_heat_sink_frontend_derives_positions_from_cell_geometry():
    component = (Path(__file__).parents[1] / "web/src/components/HeatSinkAnalysis.tsx").read_text()
    assert "function geometryCentroid" in component
    assert "const centroid = geometryCentroid(feature.geometry)" in component


def test_observed_heat_lens_initializes_derived_layers_from_visibility_state():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    assert 'id: "heat-fill"' in component
    assert 'layout: { visibility: effectiveShowHeat ? "visible" : "none" }' in component
    assert 'layout: { visibility: effectiveShowCooling ? "visible" : "none" }' in component
    assert 'setShowHeat(false)' in component
    assert 'setShowThermalSurface(true)' in component
    assert "data.thermalSources.length === 0" in component
    assert "Observed heat candidate" in component
    assert "verified components, not a promoted citywide thermal field" in component


def test_cheeger_layer_is_explicitly_stacked_above_dense_cooling_grid():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    stack = component.split("for (const layerId of [", 1)[1].split("]);", 1)[0]
    assert '"cooling-line"' in stack
    assert '"heat-fill"' in stack
    assert '"heat-line"' in stack
    assert stack.index('"heat-fill"') > stack.index('"cooling-line"')
    assert "Cheeger boundary seam" in component


def test_city_onboarding_visibility_uses_shared_bundled_readiness_resolver():
    cities = (Path(__file__).parents[1] / "web/src/routes/cities.tsx").read_text()
    detail = (Path(__file__).parents[1] / "web/src/routes/city-detail.tsx").read_text()
    card = cities.split("visibleCities.map((city) => {", 1)[1].split("return (", 1)[0]
    assert "const isBundled = isCityBundled(city);" in card
    assert "!isReady ?" in cities
    assert "!cityIsBundled ? (" in detail


def test_client_icon_rendering_does_not_assign_untrusted_html_directly():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    assert "appendScenarioIcon" in component
    assert "icon.innerHTML" not in component
    assert "dangerouslySetInnerHTML" not in component


def test_server_has_production_write_auth_and_constant_time_token_comparison():
    server = (Path(__file__).parents[1] / "server.ts").read_text()
    assert 'app.use("/api"' in server
    assert "timingSafeEqual" in server
    assert "UHD_ACCESS_TOKENS" in server
    assert 'res.status(503).json({ detail: "State-changing API access is disabled' in server


def test_python_city_responses_expose_canonical_bundled_readiness():
    api = (Path(__file__).parents[1] / "api/main.py").read_text()
    assert "bundled: bool = False" in api
    assert 'canonical["bundled"] = is_bundled_city(city_id)' in api
    assert "Runtime onboarding metadata is enrichment only" in api


def test_python_city_catalog_fails_loudly_instead_of_returning_empty_success():
    api = (Path(__file__).parents[1] / "api/main.py").read_text()
    assert 'if not result:' in api
    assert 'status_code=503, detail="City catalog unavailable"' in api


def test_city_catalog_is_the_only_browser_readiness_authority():
    root = Path(__file__).parents[1]
    readiness = (root / "web/src/lib/city-readiness.ts").read_text()
    assert "experience.bundled" not in readiness
    assert "buildBundledCityIds(cities: CityProfile[])" in readiness
    assert "return city?.bundled === true" in readiness


def test_city_uploads_restrict_extensions_to_non_executable_data_formats():
    source = (Path(__file__).parents[1] / "server/cityData.ts").read_text()
    assert "allowedExtensions" in source
    assert 'artifactBundle: new Set([".json"])' in source
    assert 'bottleneckOverlay: new Set([".json", ".geojson"])' in source
    assert ".html" not in source.split("const allowedExtensions", 1)[1].split("};", 1)[0]


def test_vercel_keeps_large_city_overlays_out_of_the_lambda_bundle():
    root = Path(__file__).parents[1]
    config = json.loads((root / "vercel.json").read_text())
    include_files = config["functions"]["api/main.py"]["includeFiles"]
    exclude_files = config["functions"]["api/main.py"]["excludeFiles"]
    assert "data/cities/**/{boundary,context,guides,metadata,sources}/**" in include_files
    assert "action_readiness" not in include_files
    assert "cooling_access" not in include_files
    assert "data/cities/**/thermal" not in include_files
    assert "data/cities/**/thermal/**" in exclude_files
    assert "data/cities/**/overlays/**" in exclude_files
    assert 'data/cities/**/{boundary,context,guides,metadata,overlays,thermal}/**/*' not in include_files
    assert '"public", "city-data"' in (root / "web/scripts/prepare-pwa.mjs").read_text()


def test_vercel_includes_canonical_city_catalog_explicitly():
    root = Path(__file__).parents[1]
    vercel = __import__("json").loads((root / "vercel.json").read_text())
    include_files = vercel["functions"]["api/main.py"]["includeFiles"]
    assert isinstance(include_files, str)
    assert "data/*.json" in include_files
    headers = vercel["headers"]
    assert any("city-catalog\\.json" in item["source"] for item in headers)


def test_vercel_enables_large_function_support_and_keeps_python_runtime_lean():
    root = Path(__file__).parents[1]
    vercel = __import__("json").loads((root / "vercel.json").read_text())
    assert vercel["env"]["VERCEL_SUPPORT_LARGE_FUNCTIONS"] == "1"
    requirements = (root / "requirements.txt").read_text()
    assert "uvicorn[standard]" not in requirements
    assert "setuptools" not in requirements


def test_deploy_asset_validator_passes_against_the_current_contract():
    root = Path(__file__).parents[1]
    result = subprocess.run(
        [sys.executable, str(root / "scripts/validate_deploy_assets.py")],
        cwd=root,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stdout + result.stderr


def test_production_build_validates_static_city_output_after_vite_build():
    root = Path(__file__).parents[1]
    package = json.loads((root / "web/package.json").read_text())
    assert "validate_static_city_output.mjs" in package["scripts"]["build"]
    validator = (root / "scripts/validate_static_city_output.mjs").read_text()
    assert '"city-data"' in validator
    assert "map_layers.json" in validator
    assert "Static city asset output is incomplete" in validator


def test_local_and_vercel_map_resolution_share_one_static_first_contract():
    root = Path(__file__).parents[1]
    api = (root / "web/src/lib/api.ts").read_text()
    map_start = api.index("export async function getCityMap")
    map_end = api.index("export async function getCityComparisonMap", map_start)
    map_source = api[map_start:map_end]
    assert "fetchStaticCityMapFallback(normalized, signal)" in map_source
    assert map_source.index("fetchStaticCityMapFallback(normalized, signal)") < map_source.index("/v1/cities/${encodeURIComponent(normalized)}/map")
    assert "import.meta.env.DEV" not in map_source
    assert "same static-first map contract" in map_source or "same map resolution order" in map_source


def test_city_directory_has_generated_catalog_fallback_and_truthful_api_states():
    root = Path(__file__).parents[1]
    api = (root / "web/src/lib/api.ts").read_text()
    page = (root / "web/src/routes/cities.tsx").read_text()
    pwa = (root / "web/scripts/prepare-pwa.mjs").read_text()
    assert 'fetch("/city-catalog.json"' in api
    assert 'join(dataRoot, "city_catalog.json")' in pwa
    assert "citiesQuery.isPending" in page
    assert "citiesQuery.isError" in page
    assert "City catalog unavailable." in page
    assert "citiesQuery.refetch()" in page


def test_catalog_cities_use_the_release_contract_without_faking_capabilities():
    root = Path(__file__).parents[1]
    catalog = __import__("json").loads((root / "data/city_catalog.json").read_text())
    for city in catalog["cities"]:
        if city["id"] == "custom":
            continue
        release = validate_city_release_state(root, city["id"])
        assert release["valid"] is True, release["errors"]
        manifest_path = root / f"data/cities/{city['id']}/metadata/map_layers.json"
        if not manifest_path.exists():
            assert release["mode"] in {"identity_only", "boundary_only"}
            continue
        manifest = __import__("json").loads(manifest_path.read_text())
        assert manifest["cityId"] == city["id"]
        assert manifest["schemaVersion"] == 1
        if release["mode"] in {"full_study", "scoped_review"}:
            assert set(("cheeger", "coolingAccess")).issubset(manifest["layers"])
        elif release["mode"] == "thermal_only":
            assert manifest["layers"] == {}
            assert manifest.get("reviewOnly") is False
            assert release["capabilities"] == {
                "boundary": True,
                "thermal": True,
                "spectral": False,
                "actionReadiness": False,
            }
        for relative_path in [manifest["boundary"], *manifest["layers"].values()]:
            if not isinstance(relative_path, str) or not relative_path.startswith(f"data/cities/{city['id']}/"):
                continue
            assert (root / relative_path).is_file(), f"Missing registered layer for {city['id']}: {relative_path}"


def test_map_tooltips_expose_observed_temperature_for_all_temperature_bearing_layers():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    assert "function observedTemperatureMarkup" in component
    assert "properties.temperatureC ?? properties.temp_c ?? properties.lst" in component
    assert "Satellite land-surface temperature" in component
    assert "Not near-surface air temperature or personal exposure" in component
    assert 'thermal-corridor-fill-${handler.source.id}' in component


def test_map_explains_observed_and_derived_grid_units_by_lens():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    styles = (Path(__file__).parents[1] / "web/src/styles.css").read_text()
    assert "Observed heat grid" in component
    assert "Priority analysis grid" in component
    assert "aggregated graph cell" in component
    assert "Different grid sizes are expected" in component
    assert ".map-unit-guide" in styles


def test_observed_heat_lens_hides_thresholded_corridors():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    evidence_block = component.split('if (lens === "evidence")', 1)[1].split('return;', 1)[0]
    assert "setShowThermalSurface(true)" in evidence_block
    assert "setShowThermalCorridors(false)" in evidence_block
    assert "Observed surface heat only" in component
    assert "derived threshold" in component


def test_action_readiness_uses_stable_priority_geography_before_fine_access_cells():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    assert "const actionReadinessData = renderActionReadinessGeojson" in component
    assert "Action readiness is its own registered planning surface" in component
    assert "data.overlayAssets?.actionReadinessUrl" in component


def test_action_view_is_exclusive_and_has_distinct_amber_encoding():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    action_block = component.split("// Action view is intentionally exclusive", 1)[1].split("};", 1)[0]
    assert "setShowHeat(false)" in action_block
    assert "setShowCooling(false)" in action_block
    assert '80, "#ea580c"' in component
    assert 'line-color": "rgba(124, 45, 18, 0.98)"' in component


def test_action_readiness_explains_the_signal_and_its_boundaries_in_the_map_ui():
    root = Path(__file__).parents[1]
    component = (root / "web/src/components/city-heat-map.tsx").read_text()
    styles = (root / "web/src/styles.css").read_text()
    assert "Where should we investigate first?" in component
    assert "60% normalized heat need + 40% cooling gap" in component
    assert "Higher means “check feasibility sooner,” not “approved project.”" in component
    assert "action-readiness-equation" in styles
    assert "action-readiness-scale" in styles
    assert "function actionReadinessBand" in component
    assert "Click the colored cell" in component
    assert "scrollIntoView({ behavior: \"smooth\", block: \"start\" })" in component


def test_cooling_gap_language_does_not_make_users_invert_low_access_into_high_priority():
    root = Path(__file__).parents[1]
    component = (root / "web/src/components/city-heat-map.tsx").read_text()
    detail_config = (root / "web/src/lib/city-detail-config.tsx").read_text()
    assert 'layerLabel: "Cooling gap"' in component
    assert "higher = harder to reach cooling" in component
    assert "Higher cooling-gap score means a harder modeled route" in component
    assert "cooling-gap cells" in detail_config


def test_map_distinguishes_cooling_gap_from_action_readiness_as_different_questions():
    root = Path(__file__).parents[1]
    component = (root / "web/src/components/city-heat-map.tsx").read_text()
    styles = (root / "web/src/styles.css").read_text()
    assert "Cooling gap score" in component
    assert "Action Readiness area" in component
    assert "How hard is modeled access to cooling here?" in component
    assert "Where should we investigate first?" in component
    assert "map-signal-key-card" in styles


def test_atlas_does_not_render_legacy_nonspatial_saved_scenarios():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    assert "const atlasScenario = spatialScenario ??" in component
    assert "scenarioSpatialActionCount(explicitlySelectedScenario) > 0" in component
    assert "buildScenarioInterventionGrid(atlasScenario" in component
    assert "buildScenarioActionMarkers(scenarioInterventionGridGeojson, atlasScenario)" in component


def test_atlas_scenario_markers_use_shared_semantic_icons_not_numbered_map_labels():
    root = Path(__file__).parents[1]
    component = (root / "web/src/components/city-heat-map.tsx").read_text()
    styles = (root / "web/src/styles.css").read_text()
    assert "scenarioActionIconKind(theme.kind, action.name)" in component
    assert "Semantic SVG DOM markers replace the old numbered circle/label pair" in component
    assert 'updateLayerVisibility("scenario-intervention-marker-label", false)' in component
    assert "atlasScenario.recommendedActions.flatMap" in component
    assert "Declared target bounds; exact cell not released" in component
    assert 'className = "scenario-marker-visual"' in component
    assert "transform: translate(-50%, -50%) scale(var(--scenario-scale));" in styles


def test_scenario_marker_zoom_scaling_is_visible_and_maplibre_safe():
    root = Path(__file__).parents[1]
    component = (root / "web/src/components/city-heat-map.tsx").read_text()
    styles = (root / "web/src/styles.css").read_text()
    assert "Math.max(0.72, Math.min(1.18" in component
    assert "const visual = document.createElement(\"span\")" in component
    assert "width: 42px;" in styles
    assert "width: 26px;" in styles


def test_scenario_markers_use_semantic_intervention_icons_not_generic_bubbles():
    root = Path(__file__).parents[1]
    component = (root / "web/src/components/city-heat-map.tsx").read_text()
    styles = (root / "web/src/styles.css").read_text()
    for icon_kind in ("cool_pavement", "cool_surface", "cooling_access", "permeable_paving"):
        assert f'iconKind === "{icon_kind}"' in component
        assert f"is-{icon_kind}" in styles
    assert 'icon.style.color = markerData.color' in component
    assert "background: transparent;" in styles
    assert 'renderedIcon.setAttribute("stroke", markerData.color)' in component
    assert "sharedScenarioMapMarkers" in component
    assert "scenarioActionMarkersGeojson.features.flatMap" in component


def test_city_switch_resets_city_scoped_map_layers_and_source_selection():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    city_reset = component.split("// Layer visibility is city-scoped.", 1)[1].split("}, [data.cityId]);", 1)[0]
    assert "deriveCityMapDefaultExperience(data)" in city_reset
    assert "setMapLens(nextExperience.lens)" in city_reset
    assert "setShowActionReadiness(nextExperience.showActionReadiness)" in city_reset
    assert "setShowThermalSurface(nextExperience.showThermalSurface)" in city_reset
    assert 'setSelectedThermalSourceId(data.thermalSources[0]?.id ?? "none")' in city_reset


def test_city_atlas_remounts_map_document_per_city():
    shell = (Path(__file__).parents[1] / "web/src/components/city-atlas-shell.tsx").read_text()
    assert '<CityHeatMap key={data.cityId}' in shell


def test_non_custom_map_lenses_enforce_exclusive_layer_invariants():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    invariant = component.split("// Keep the displayed lens and layer state as one invariant.", 1)[1].split("}, [mapLens]);", 1)[0]
    assert 'if (mapLens === "priority")' in invariant
    assert 'else if (mapLens === "evidence")' in invariant
    assert 'else if (mapLens === "action")' in invariant
    assert "setShowActionReadiness(false)" in invariant
    assert "setShowThermalSurface(true)" in invariant
    assert "setShowHeat(false)" in invariant


def test_maplibre_visibility_is_derived_from_lens_not_raw_toggle_state():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    assert "const effectiveShowActionReadiness = mapLens === \"action\"" in component
    assert 'updateLayerVisibility("action-readiness-fill", effectiveShowActionReadiness);' in component
    assert 'updateLayerVisibility("heat-fill", effectiveShowHeat);' in component
    assert 'updateLayerVisibility("cooling-fill", effectiveShowCooling);' in component
    assert "renderActionReadinessGeojson" in component.split("effectiveShowThermalSurface,", 1)[1].split("showBoundary", 1)[0]


def test_scenario_grid_source_is_registered_before_its_layers():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    source_index = component.index('map.addSource("scenario-interventions"')
    fill_index = component.index('id: "scenario-interventions-grid-fill"')
    line_index = component.index('id: "scenario-interventions-grid-line"')
    assert source_index < fill_index < line_index


def test_scenario_polygon_and_marker_sources_update_independently():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    update_start = component.index('const source = map.getSource("scenario-interventions")')
    update_end = component.index('}, [mapReady, scenarioActionMarkersGeojson, scenarioInterventionGridGeojson]);', update_start)
    update_block = component[update_start:update_end]
    assert 'source?.setData(scenarioInterventionGridGeojson as any);' in update_block
    assert 'markerSource?.setData(scenarioActionMarkersGeojson as any);' in update_block
    assert 'if (!source)' not in update_block


def test_atlas_prefers_spatially_eligible_scenarios_without_rewriting_history():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    assert "scenarioSpatialActionCount" in component
    assert "right.spatialCount - left.spatialCount" in component
    assert "Historical records are retained for auditability" in component


def test_atlas_requests_a_spatial_preview_even_without_saved_scenario_history():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    preview_block = component.split("const controller = new AbortController();", 1)[1].split(".then((preview)", 1)[0]
    assert "const explicitlySelectedScenario = useMemo" in component
    assert "explicitlySelectedScenario?.budgetUsd ?? ATLAS_DEFAULT_SCENARIO_SELECTION.budgetUsd" in preview_block
    assert "ATLAS_DEFAULT_SCENARIO_SELECTION.budgetUsd" in preview_block
    assert "ATLAS_DEFAULT_SCENARIO_SELECTION.planningMode" in preview_block
    assert 'previewWhatIfScenario(data.cityId, budgetUsd, planningMode' in preview_block


def test_atlas_does_not_auto_select_a_legacy_saved_scenario_or_scale_the_map_anchor():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    assert "if (!selectedScenarioId || !cityScenarios.some" not in component
    assert "scenarioMarkerElementsRef.current.push(visual)" in component
    assert "visual.style.setProperty(\"--scenario-scale\", scale.toFixed(2))" in component
    assert "visual.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(2)})`" in component
    assert "Math.max(0.72, Math.min(1.18" in component
    assert 'visual.style.setProperty("width", `${Math.round(24 * scale)}px`, "important")' in component
    assert 'svg.style.setProperty("width", `${Math.round(19 * scale)}px`, "important")' in component
    assert 'map.on("zoomend", scaleMarkers)' in component


def test_scenario_context_is_hoverable_on_fill_outline_circle_and_label():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    for layer_id in (
        "scenario-interventions-grid-fill",
        "scenario-interventions-grid-line",
        "scenario-intervention-marker-circle",
        "scenario-intervention-marker-label",
    ):
        assert f'"mousemove", "{layer_id}"' in component
    assert "Displayed scenario:" in component


def test_local_api_reload_watches_runtime_inputs_not_the_whole_repository():
    script = (Path(__file__).parents[1] / "scripts/run_api.sh").read_text()
    assert '--reload-dir "${ROOT_DIR}/api"' in script
    assert '--reload-dir "${ROOT_DIR}/core"' in script
    assert '--reload-dir "${ROOT_DIR}/data"' in script
    assert 'api.main:app --reload "$@"' not in script


def test_action_readiness_map_field_is_declared_in_api_response_contract():
    api = (Path(__file__).parents[1] / "api/main.py").read_text()
    assert "actionReadinessGeojson: dict[str, object] | None = None" in api


def test_action_readiness_cells_have_first_class_evidence_selection():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    assert "type ActionEvidenceSelection" in component
    assert "setSelectedActionEvidence({" in component
    assert "Action Readiness is a separate derived grid" in component
    assert '<h3>{selectedActionEvidence ? "Action Readiness evidence"' in component
    assert "How this cell was calculated" in component
    assert "Higher values mean a stronger reason to investigate sooner" in component


def test_map_never_presents_polygon_centroids_as_intervention_sites():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    assert "The marker is the envelope center of matched evidence cells" in component
    assert "Investigation marker · no intervention site has been verified" in component
    assert 'updateLayerVisibility("scenario-interventions-circle", false);' in component
    assert "Only then can this zone-level hypothesis become a site-level recommendation." in component
    assert "Markers show recommended action types" not in component
    assert 'setActiveControlTab("actions")' in component
    assert "Select a ranked heat or cooling-gap polygon to generate the ranked action set." in component
    assert "Ranked recommendation for this evidence area" in component
    assert "Required before site recommendation" in component


def test_node_dev_map_payload_registers_action_readiness_independently():
    server_maps = (Path(__file__).parents[1] / "server/cityMaps.ts").read_text()
    assert "const actionReadinessRel" in server_maps
    assert "actionReadinessGeojson: actionReadinessFc" in server_maps


def test_city_map_manifest_is_the_shared_layer_path_contract():
    root = Path(__file__).parents[1]
    json = __import__("json")
    for city in ("boston", "new-york-city"):
        manifest = json.loads((root / f"data/cities/{city}/metadata/map_layers.json").read_text())
        assert manifest["schemaVersion"] == 1
        layers = manifest["layers"]
        if not layers:
            continue
        assert "cheeger" in layers and "coolingAccess" in layers
        assert "actionReadiness" in layers or "coolingAccess" in layers
    assert "map_layers.json" in (root / "server/cityMaps.ts").read_text()
    assert "map_layers.json" in (root / "core/city_maps.py").read_text()
    assert "deriveActionReadinessLayer" in (root / "server/cityMaps.ts").read_text()
    assert "_derive_action_readiness" in (root / "core/city_maps.py").read_text()


def test_lazy_loaded_geojson_layers_share_the_municipal_boundary_contract():
    api = (Path(__file__).parents[1] / "api/main.py").read_text()
    server = (Path(__file__).parents[1] / "server/cityMaps.ts").read_text()
    assert "_clip_overlay_to_municipal_boundary" in api
    assert "municipalBoundaryClipped" in api
    assert "sourceFeatureCount" in api
    assert "boundaryPolicy" in api
    assert "all(_ring_contains_point(point[0], point[1], polygon[0])" in api
    assert "featureIsInsideBoundary" in server
    assert "outsideBoundaryFeatureCount" in server
    core = (Path(__file__).parents[1] / "core/city_maps.py").read_text()
    assert "_select_administrative_boundary_features" in core
    assert "Preserve every registered part" in core


def test_browser_lazy_loaded_layers_are_clipped_before_maplibre_receives_them():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    assert "function clipGeoJsonToBoundary" in component
    assert "feature-vertices-inside-municipal-boundary" in component
    assert "clipGeoJsonToBoundary(validPayload, data.boundaryGeojson)" in component
    assert "data.boundaryGeojson" in component.split("}, [data.accessGeojson", 1)[1].split("]);", 1)[0]


def test_cooling_gap_score_explains_its_direction_and_source_inputs():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    assert "function coolingGapCalculation" in component
    assert "cooling_sink_resistance_proxy" in component
    assert "100 − the legacy modeled access score" in component
    assert "How it is calculated:" in component


def test_atlas_exposes_a_brief_mathematical_model_summary():
    component = (Path(__file__).parents[1] / "web/src/components/city-heat-map.tsx").read_text()
    assert 'aria-label="Mathematical model summary"' in component
    assert "City cells become nodes in a weighted graph" in component
    assert "Action Readiness = 60% normalized heat need + 40% Cooling Gap" in component

