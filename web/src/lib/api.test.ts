import { afterEach, describe, expect, it, vi } from "vitest";

import { API_TIMEOUT_MS, CITY_MAP_TIMEOUT_MS, HEAT_SINK_TIMEOUT_MS, ApiError, createWhatIfScenarios, getCity, getCityComparisonMap, getCityExperience, getCityMap, getCityOnboardingContract, getCityReadiness, getHeatSinkAnalysis, getMitigationLabGraphDelta, heatSinkAnalysisQueryKey, listCities, listScenarios, previewWhatIfScenario, runRobustnessExperiment } from "./api";
import { CITY_CATALOG } from "./city-catalog";
import { defaultStudyCityId } from "./study-city";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("api client", () => {
  it("normalizes legacy onboarding responses before the city page renders", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      cityId: "tokyo",
      cityName: "Tokyo",
      status: "upload_first",
      ready: false,
      bundled: false,
      contractVersion: 1,
      releaseStage: "validated_review",
      readinessLabel: "Validated review",
      evidenceScope: "coverage_constrained_review",
      capabilities: { catalog: true, boundary: true, actionReadiness: true },
    }), { status: 200, headers: { "Content-Type": "application/json" } })));

    const result = await getCityOnboardingContract("tokyo");

    expect(result.candidateEvidence).toEqual([]);
    expect(result.checks).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.nextSteps).toEqual([]);
    expect(result.capabilities).toEqual({ catalog: true, boundary: true, spectral: false, actionReadiness: true, thermal: false });
  });

  it("normalizes the legacy scenario envelope before city rendering", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ scenarios: [] }), { status: 200, headers: { "Content-Type": "application/json" } }))));

    await expect(listScenarios("tokyo")).resolves.toEqual([]);
  });
  it("gives map payloads a bounded timeout larger than metadata requests", () => {
    expect(CITY_MAP_TIMEOUT_MS).toBeGreaterThan(API_TIMEOUT_MS);
    expect(CITY_MAP_TIMEOUT_MS).toBe(45_000);
  });

  it("reconciles a stale empty comparison response with the canonical full-map response", async () => {
    const emptyComparison = {
      cityId: "tokyo",
      cityName: "Tokyo",
      boundary: [],
      heatZones: [],
      accessZones: [],
      bounds: null,
      actionReadinessGeojson: null,
    };
    const fullMap = {
      ...emptyComparison,
      boundary: [[139.6, 35.5], [139.8, 35.5], [139.8, 35.8]] as Array<[number, number]>,
      heatZones: [{ id: "tokyo-heat-1", score: 0.8 }],
      bounds: { minLng: 139.6, minLat: 35.5, maxLng: 139.8, maxLat: 35.8 },
    };
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(emptyComparison), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(fullMap), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await getCityComparisonMap("tokyo");

    expect(result.cityId).toBe("tokyo");
    expect(result.heatZones).toHaveLength(1);
    expect(result.bounds?.minLng).toBe(139.6);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects a comparison response for a different city instead of rendering stale geometry", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      cityId: "boston", cityName: "Boston", boundary: [], heatZones: [], accessZones: [], bounds: null,
    }), { status: 200, headers: { "Content-Type": "application/json" } })));

    await expect(getCityComparisonMap("tokyo")).rejects.toThrow("Comparison map identity mismatch");
  });

  it("uses the city-scoped static Cheeger asset when Vercel omits raw overlays from the API bundle", async () => {
    const emptyComparison = { cityId: "tokyo", cityName: "Tokyo", boundary: [], heatZones: [], accessZones: [], bounds: null, actionReadinessGeojson: null };
    const manifest = {
      cityId: "tokyo",
      boundary: "data/cities/tokyo/boundary/municipal_boundary.geojson",
      layers: { cheeger: "data/cities/tokyo/overlays/cheeger_candidate.geojson" },
    };
    const boundary = { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Polygon", coordinates: [[[139.6, 35.5], [139.8, 35.5], [139.8, 35.8], [139.6, 35.5]]] }, properties: {} }] };
    const heat = { type: "FeatureCollection", features: [{ type: "Feature", id: "tokyo-cell-1", geometry: { type: "Polygon", coordinates: [[[139.6, 35.5], [139.7, 35.5], [139.7, 35.6], [139.6, 35.5]]] }, properties: { priority: 82, priority_class: "high" } }] };
    const empty = { type: "FeatureCollection", features: [] };
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(emptyComparison), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...emptyComparison, boundary: [], heatZones: [], bounds: null }), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(manifest), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(boundary), { status: 200, headers: { "Content-Type": "application/geo+json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(heat), { status: 200, headers: { "Content-Type": "application/geo+json" } }))
      .mockResolvedValue(new Response(JSON.stringify(empty), { status: 200, headers: { "Content-Type": "application/geo+json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await getCityComparisonMap("tokyo");

    expect(result.heatZones).toHaveLength(1);
    expect(result.heatZones[0].score).toBe(82);
    expect(result.bounds?.minLng).toBe(139.6);
  });

  it("uses one canonical identity and bounded cold-start timeout for heat-sink requests", () => {
    expect(HEAT_SINK_TIMEOUT_MS).toBe(45_000);
    expect(heatSinkAnalysisQueryKey({ cityId: "boston" })).toEqual(
      heatSinkAnalysisQueryKey({ cityId: "boston", tau: 1.2, fiedlerWeight: 0.55, seamPermeability: 0.65 }),
    );
  });

  it("cancels obsolete heat-sink requests when parameters change", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("cancelled", "AbortError")), { once: true });
    }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();

    const request = getHeatSinkAnalysis({ cityId: "boston" }, controller.signal);
    controller.abort();

    await expect(request).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("cancels a stale city-map download when the caller changes scope", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("cancelled", "AbortError")), { once: true });
    }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();

    const request = getCityMap("boston", controller.signal);
    controller.abort();

    await expect(request).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("cancels an obsolete scenario preview when the city scope changes", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("cancelled", "AbortError")), { once: true });
    }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();

    const request = previewWhatIfScenario("boston", 120_000, "benchmark_share", undefined, controller.signal);
    controller.abort();

    await expect(request).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("uses the generated spatial scenario contract when deployed computation is rejected", async () => {
    const staticScenario = {
      id: "static-atlas-chicago-120000-benchmark-share",
      cityId: "chicago",
      label: "Atlas spatial preview · $120,000",
      planningMode: "benchmark_share",
      budgetUsd: 120000,
      recommendedActions: [{ interventionId: "trees", targetId: "chicago:target-1", targetBounds: [-88, 41, -87, 42], evidenceMode: "spectral_action_readiness", allocatedBudgetUsd: 1000 }],
    };
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "payment required" }), { status: 402 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ cities: { chicago: { defaultScenario: staticScenario } } }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const scenario = await previewWhatIfScenario("chicago", 120_000, "benchmark_share");

    expect(scenario.id).toBe(staticScenario.id);
    expect(scenario.recommendedActions[0].targetBounds).toEqual([-88, 41, -87, 42]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not accept a successful generic benchmark when the canonical spatial catalog is available", async () => {
    const genericScenario = {
      id: "generic-benchmark",
      cityId: "boston",
      label: "Generic benchmark",
      planningMode: "benchmark_share",
      budgetUsd: 120000,
      recommendedActions: [{ interventionId: "trees", name: "Trees", allocatedBudgetUsd: 1000, evidenceMode: "generic_comparative_benchmark" }],
      evidenceSummary: { mode: "generic_comparative_benchmark" },
    };
    const staticScenario = {
      id: "static-atlas-boston-120000-benchmark-share",
      cityId: "boston",
      label: "Atlas spatial preview · $120,000",
      planningMode: "benchmark_share",
      budgetUsd: 120000,
      recommendedActions: [{ interventionId: "trees", name: "Trees", targetId: "boston:target-1", targetBounds: [-71.1, 42.3, -71, 42.4], evidenceMode: "spectral_action_readiness", allocatedBudgetUsd: 1000 }],
    };
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(genericScenario), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ cities: { boston: { defaultScenario: staticScenario } } }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const scenario = await previewWhatIfScenario("boston", 120_000, "benchmark_share");

    expect(scenario.id).toBe(staticScenario.id);
    expect(scenario.recommendedActions[0].targetId).toBe("boston:target-1");
  });

  it("normalizes missing runtime collections before components consume them", async () => {
    const manifest = { cityId: "boston", boundary: "data/cities/boston/boundary/municipal_boundary.geojson", layers: {} };
    const boundary = { type: "FeatureCollection", features: [] };
    const empty = { type: "FeatureCollection", features: [] };
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ cityId: "boston", cityName: "Boston" }), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ cityId: "boston", cityName: "Boston" }), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(manifest), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(boundary), { status: 200, headers: { "Content-Type": "application/geo+json" } }))
      .mockImplementation(async () => new Response(JSON.stringify(empty), { status: 200, headers: { "Content-Type": "application/geo+json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const experience = await getCityExperience("boston");
    const readiness = await getCityReadiness("boston");
    const map = await getCityMap("boston");

    expect(experience.availablePackageIds).toEqual([]);
    expect(experience.studyCards).toEqual([]);
    expect(readiness.checks).toEqual([]);
    expect(map.thermalSources).toEqual([]);
    expect(map.heatZones).toEqual([]);
    expect(map.accessZones).toEqual([]);
  });

  it("falls back to the bounded comparison contract when the full atlas is rejected with 402", async () => {
    const comparison = {
      cityId: "boston",
      cityName: "Boston",
      boundary: [[-71.1, 42.3], [-71, 42.3], [-71, 42.4]] as Array<[number, number]>,
      heatZones: [],
      accessZones: [],
      bounds: { minLng: -71.1, minLat: 42.3, maxLng: -71, maxLat: 42.4 },
      actionReadinessGeojson: { type: "FeatureCollection", features: [] },
    };
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("{}", { status: 402 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "payment required" }), { status: 402 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(comparison), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const map = await getCityMap("boston");

    // Static package, full-map, bounded-comparison, and the bounded-map
    // reconciliation and static-package requests are all deliberate parts of the resilient
    // fallback chain.
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(map.cityId).toBe("boston");
    expect(map.truthMode.headline).toBe("Bounded comparison fallback");
    expect(map.liveThermalAdapter.status).toBe("unavailable");
  });

  it("falls back to bundled city assets when both API map contracts are rejected", async () => {
    const manifest = { cityId: "boston", boundary: "data/cities/boston/boundary/municipal_boundary.geojson", layers: { cheeger: "data/cities/boston/overlays/cheeger_bottleneck.geojson", coolingAccess: "data/cities/boston/overlays/cooling_access.geojson", observedHeat: "data/cities/boston/overlays/observed_heat.geojson" } };
    const boundary = { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Polygon", coordinates: [[[-71.1, 42.3], [-71, 42.3], [-71, 42.4], [-71.1, 42.3]]] }, properties: {} }] };
    const empty = { type: "FeatureCollection", features: [] };
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("{}", { status: 402 }))
      .mockResolvedValueOnce(new Response("{}", { status: 402 }))
      .mockResolvedValueOnce(new Response("{}", { status: 402 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(manifest), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(boundary), { status: 200, headers: { "Content-Type": "application/geo+json" } }))
      .mockImplementation(async () => new Response(JSON.stringify(empty), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const map = await getCityMap("boston");
    expect(map.truthMode.headline).toBe("Bundled asset fallback");
    expect(map.boundaryGeojson).toEqual(boundary);
  });

  it("hydrates static city layers when production API returns metadata without overlays", async () => {
    const manifest = { cityId: "boston", boundary: "data/cities/boston/boundary/municipal_boundary.geojson", layers: { cheeger: "data/cities/boston/overlays/cheeger_bottleneck.geojson", coolingAccess: "data/cities/boston/overlays/cooling_access.geojson", observedHeat: "data/cities/boston/overlays/observed_heat.geojson" } };
    const boundary = { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Polygon", coordinates: [[[-71.1, 42.3], [-71, 42.3], [-71, 42.4], [-71.1, 42.3]]] }, properties: {} }] };
    const cooling = { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Polygon", coordinates: [[[-71.1, 42.3], [-71, 42.3], [-71, 42.4], [-71.1, 42.3]]] }, properties: {} }] };
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(manifest), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(boundary), { status: 200, headers: { "Content-Type": "application/geo+json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(cooling), { status: 200, headers: { "Content-Type": "application/geo+json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(cooling), { status: 200, headers: { "Content-Type": "application/geo+json" } }))
      .mockResolvedValue(new Response(JSON.stringify(cooling), { status: 200, headers: { "Content-Type": "application/geo+json" } }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("DEV", false);

    const map = await getCityMap("boston");

    expect(map.cityId).toBe("boston");
    expect(map.truthMode.headline).toBe("Bundled asset fallback");
    expect(map.boundaryGeojson).toEqual(boundary);
    expect(map.observedHeatGeojson).not.toBeNull();
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(4);
  });

  it("hydrates the evidence lens from the shared static thermal display contract", async () => {
    const manifest = {
      cityId: "boston",
      boundary: "data/cities/boston/boundary/municipal_boundary.geojson",
      thermalDisplayManifest: "data/cities/boston/metadata/thermal_display_manifest.json",
      layers: {},
    };
    const boundary = { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Polygon", coordinates: [[[-71.1, 42.3], [-71, 42.3], [-71, 42.4], [-71.1, 42.3]]] }, properties: {} }] };
    const evidenceCell = { type: "Feature", geometry: { type: "Polygon", coordinates: [[[-71.1, 42.3], [-71, 42.3], [-71, 42.4], [-71.1, 42.3]]] }, properties: { temp_c: 34 } };
    const collection = { type: "FeatureCollection", features: [evidenceCell] };
    const thermalManifest = {
      version: 1,
      cityId: "boston",
      sources: [{ id: "landsat", label: "Landsat", surfacePath: "data/cities/boston/thermal/generated/landsat.surface.geojson", corridorPath: "data/cities/boston/thermal/generated/landsat.corridor.geojson" }],
    };
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("thermal_display_manifest")) return new Response(JSON.stringify(thermalManifest), { status: 200, headers: { "Content-Type": "application/json" } });
      if (url.includes("landsat.surface") || url.includes("landsat.corridor")) return new Response(JSON.stringify(collection), { status: 200, headers: { "Content-Type": "application/geo+json" } });
      if (url.endsWith("map_layers.json")) return new Response(JSON.stringify(manifest), { status: 200, headers: { "Content-Type": "application/json" } });
      if (url.includes("municipal_boundary")) return new Response(JSON.stringify(boundary), { status: 200, headers: { "Content-Type": "application/geo+json" } });
      return new Response(JSON.stringify({ type: "FeatureCollection", features: [] }), { status: 200, headers: { "Content-Type": "application/geo+json" } });
    });
    vi.stubGlobal("fetch", fetchMock);

    const map = await getCityMap("boston");

    expect(map.thermalSources).toHaveLength(1);
    expect(map.thermalSources[0]?.surfaceGeojson.features).toHaveLength(1);
    expect(map.thermalSources[0]?.corridorGeojson.features).toHaveLength(1);
    expect(map.truthMode.caution).toContain("boundary-masked display export");
  });

  it("uses the same static-first map contract in local development", async () => {
    const manifest = { cityId: "boston", boundary: "data/cities/boston/boundary/municipal_boundary.geojson", layers: {} };
    const boundary = { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Polygon", coordinates: [[[-71.1, 42.3], [-71, 42.3], [-71, 42.4], [-71.1, 42.3]]] }, properties: {} }] };
    const empty = { type: "FeatureCollection", features: [] };
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(manifest), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(boundary), { status: 200, headers: { "Content-Type": "application/octet-stream" } }))
      .mockImplementation(async () => new Response(JSON.stringify(empty), { status: 200, headers: { "Content-Type": "application/octet-stream" } }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("DEV", true);

    const map = await getCityMap("boston");

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/city-data/boston/metadata/map_layers.json");
    expect(map.boundaryGeojson).toEqual(boundary);
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes("/api/v1/cities/boston/map"))).toBe(false);
  });

  it("derives usable bounds from multipolygon city boundaries", async () => {
    const manifest = {
      cityId: "tokyo",
      boundary: "data/cities/tokyo/boundary/municipal_boundary.geojson",
      layers: {},
    };
    const boundary = {
      type: "FeatureCollection",
      features: [{
        type: "Feature",
        geometry: {
          type: "MultiPolygon",
          coordinates: [
            [[[-140, 35], [-139, 35], [-139, 36], [-140, 35]]],
            [[[139, 35], [140, 35], [140, 36], [139, 35]]],
          ],
        },
        properties: {},
      }],
    };
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(manifest), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(boundary), { status: 200, headers: { "Content-Type": "application/geo+json" } }))
      .mockResolvedValue(new Response(JSON.stringify({ type: "FeatureCollection", features: [] }), { status: 200, headers: { "Content-Type": "application/geo+json" } }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("DEV", false);

    const map = await getCityMap("tokyo");

    expect(map.bounds).toEqual({ minLng: -140, minLat: 35, maxLng: 140, maxLat: 36 });
    expect(map.boundary).toEqual([
      { x: -140, y: 35 },
      { x: -139, y: 35 },
      { x: -139, y: 36 },
      { x: -140, y: 35 },
    ]);
    expect(map.boundaryGeojson).toEqual(boundary);
  });

  it("keeps small closed multipolygon rings valid when bounding static display geometry", async () => {
    const manifest = {
      cityId: "chicago",
      boundary: "data/cities/chicago/boundary/municipal_boundary.geojson",
      layers: {},
    };
    const boundary = {
      type: "FeatureCollection",
      features: Array.from({ length: 2000 }, (_, index) => {
        const lng = -88 + index / 100000;
        const lat = 41 + index / 100000;
        return {
          type: "Feature",
          geometry: { type: "MultiPolygon", coordinates: [[[[lng, lat], [lng + 0.00001, lat], [lng + 0.00001, lat + 0.00001], [lng, lat]]]] },
          properties: {},
        };
      }),
    };
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(manifest), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(boundary), { status: 200, headers: { "Content-Type": "application/geo+json" } }))
      .mockResolvedValue(new Response(JSON.stringify({ type: "FeatureCollection", features: [] }), { status: 200, headers: { "Content-Type": "application/geo+json" } }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("DEV", false);

    const map = await getCityMap("chicago");
    const rings = map.boundaryGeojson?.features.map((feature) => (feature.geometry as { coordinates: unknown[][][][] }).coordinates[0][0]) ?? [];
    expect(rings.every((ring) => ring.length >= 4)).toBe(true);
  });

  it("retries idempotent GET requests on transient failures", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: "temporary" } }), {
          status: 503,
          headers: { "Content-Type": "application/json", "x-request-id": "req-1" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ cities: [{ id: defaultStudyCityId, name: "Study city" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json", "x-request-id": "req-2" },
        }),
      );

    vi.stubGlobal("fetch", fetchMock);

    const cities = await listCities();

    expect(cities).toHaveLength(CITY_CATALOG.length);
    expect(cities[0]?.id).toBe(defaultStudyCityId);
    expect(cities.find((city) => city.id === "tokyo")?.name).toBe("Tokyo");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("uses the bundled canonical catalog when API and static fallback are unavailable", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("network unavailable"));
    vi.stubGlobal("fetch", fetchMock);

    const cities = await listCities();

    expect(cities.map((city) => city.id)).toEqual([
      "boston",
      "new-york-city",
      "chicago",
      "los-angeles",
      "houston",
      "bengaluru",
      "london",
      "tokyo",
      "custom",
    ]);
    expect(cities.find((city) => city.id === "boston")?.releaseStage).toBe("bundled");
    expect(cities.find((city) => city.id === "bengaluru")?.baselineTempC).toBe(39.5);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("throws ApiError for non-retryable status failures", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ message: "not-found" }), {
        status: 404,
        headers: { "Content-Type": "application/json", "x-request-id": "req-404" },
      }),
    );
    vi.stubGlobal(
      "fetch",
      fetchMock,
    );

    try {
      await getCity("missing-city");
      throw new Error("Expected getCity to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ status: 404, requestId: "req-404" });
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("generates public what-if scenarios through the deployment-safe read-only contract", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ id: "preview-safe" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await createWhatIfScenarios(defaultStudyCityId, 100000, {
      label: "Boston starter",
      presetKey: "starter",
      planningMode: "evidence_first",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [requestUrl, requestInit] = fetchMock.mock.calls[0];
    const url = new URL(String(requestUrl), "https://example.test");
    expect(url.pathname).toBe("/api/v1/scenarios/preview");
    expect(url.searchParams.get("city_id")).toBe(defaultStudyCityId);
    expect(url.searchParams.get("budget_usd")).toBe("100000");
    expect(url.searchParams.get("planning_mode")).toBe("evidence_first");
    expect(url.searchParams.get("label")).toBe("Boston starter");
    expect(url.searchParams.get("preset_key")).toBe("starter");
    expect(requestInit?.method).toBe("GET");
  });

  it("routes every public interactive computation through idempotent preview contracts", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await getMitigationLabGraphDelta(2);
    await runRobustnessExperiment({ edgeRetention: 0.65, trials: 512, redundantLinks: 3 });

    const requests = fetchMock.mock.calls.map(([requestUrl, requestInit]) => ({
      url: new URL(String(requestUrl), "https://example.test"),
      method: requestInit?.method,
    }));
    expect(requests).toHaveLength(2);
    expect(requests[0]?.url.pathname).toBe("/api/v1/mitigation-lab/graph-delta/preview");
    expect(requests[0]?.url.searchParams.get("redundantLinks")).toBe("2");
    expect(requests[0]?.method).toBe("GET");
    expect(requests[1]?.url.pathname).toBe("/api/v1/robustness/lab/preview");
    expect(requests[1]?.url.searchParams.get("edgeRetention")).toBe("0.65");
    expect(requests[1]?.url.searchParams.get("trials")).toBe("512");
    expect(requests[1]?.url.searchParams.get("redundantLinks")).toBe("3");
    expect(requests[1]?.method).toBe("GET");
  });

  it("requests heat-sink analysis with spectral diffusion parameters", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          cityId: "boston",
          cityName: "Boston",
          available: true,
          parameters: { tau: 1.5, fiedlerWeight: 0.6, seamPermeability: 0.7 },
          summary: {
            totalCells: 117,
            highPotentialCells: 48,
            peakPotentialCells: 18,
            peakPotentialScore: 98.9,
            meanConductance: 0.214,
            baselineLambda2: 0.032,
            effectiveLambda2: 0.05,
            bridgeableCells: 22,
            reachableSharePct: 61.5,
          },
          boundaryGeojson: null,
          cellsGeojson: { type: "FeatureCollection", features: [] },
          heatmapPointsGeojson: { type: "FeatureCollection", features: [] },
          rankedZones: [],
          methodology: [],
          limitations: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const payload = await getHeatSinkAnalysis({
      cityId: "boston",
      tau: 1.5,
      fiedlerWeight: 0.6,
      seamPermeability: 0.7,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/heat-sink-analysis?cityId=boston&tau=1.5&fiedlerWeight=0.6&seamPermeability=0.7",
      expect.any(Object),
    );
    expect(payload.summary.effectiveLambda2).toBe(0.05);
    expect(payload.summary.totalCells).toBe(117);
  });
});
