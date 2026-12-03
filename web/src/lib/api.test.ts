import { afterEach, describe, expect, it, vi } from "vitest";

import { API_TIMEOUT_MS, CITY_MAP_TIMEOUT_MS, ApiError, createWhatIfScenarios, getCity, getHeatSinkAnalysis, listCities } from "./api";
import { defaultStudyCityId } from "./study-city";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("api client", () => {
  it("gives map payloads a bounded timeout larger than metadata requests", () => {
    expect(CITY_MAP_TIMEOUT_MS).toBeGreaterThan(API_TIMEOUT_MS);
    expect(CITY_MAP_TIMEOUT_MS).toBe(45_000);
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

    expect(cities).toHaveLength(1);
    expect(cities[0]?.id).toBe(defaultStudyCityId);
    expect(fetchMock).toHaveBeenCalledTimes(2);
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

  it("does not retry non-idempotent POST requests", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ message: "service-unavailable" }), {
        status: 503,
        headers: { "Content-Type": "application/json", "x-request-id": "req-503" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(createWhatIfScenarios(defaultStudyCityId, 100000)).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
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
