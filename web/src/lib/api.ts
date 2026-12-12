import { normalizeCityKey } from "./study-city";
import { CITY_CATALOG } from "./city-catalog";
import type { AddressAdviceContext, ArtifactRecord, AuthSession, BenchmarkSuite, BundledPackage, CityComparisonMapData, CityDataRegistration, CityDataUploadResult, CityDataUploadRole, CityExperience, CityLiveThermalAdapter, CityMapData, CityOnboardingContract, CityOnboardingInput, CityOnboardingResult, CityProfile, CitySpectral, CostSource, GeoJsonFeatureCollection, HeatSinkAnalysisPayload, InterventionRecord, MitigationLabBaseline, MitigationLabGraphBaseline, MitigationLabGraphDelta, PackageValidation, PlannerValidation, PlanningMode, PlanningReadiness, RobustnessLab, RobustnessLabExperiment, RunDetail, RunRecord, ScenarioAuditStatus, ScenarioRecord, TrustAudit, WorkspaceMembership } from "./types";

// Local development must always use the same-origin Vite proxy. Allowing a
// configured remote base URL here makes a local browser silently call a
// deployment (and surface deployment-only statuses such as 402), which is
// impossible to diagnose from the local API logs. Remote API use remains an
// explicit production/build-time configuration.
const configuredApiBaseUrl = String(import.meta.env.VITE_API_BASE_URL || "").trim();
const API_BASE_URL = import.meta.env.DEV ? "/api" : configuredApiBaseUrl || "/api";
// Keep the app responsive when a local or remote service is unavailable.
// A single, brief retry catches transient failures without trapping people on a spinner.
export const API_TIMEOUT_MS = 8000;
export const PUBLIC_COMPUTATION_TIMEOUT_MS = 45_000;
// Scenario previews perform a bounded allocation calculation and can be
// slower on a serverless cold start than ordinary metadata requests. Keep a
// finite limit, but do not classify a valid slow preview as a connection error.
export const SCENARIO_PREVIEW_TIMEOUT_MS = PUBLIC_COMPUTATION_TIMEOUT_MS;
// Map payloads contain GeoJSON and thermal surfaces and can legitimately take
// longer than small metadata requests. Keep a finite upper bound, but do not
// abort a valid city atlas using the general-purpose API timeout.
export const CITY_MAP_TIMEOUT_MS = 45_000;
// Spectral graph analysis is CPU-bound on a cold artifact version. It is
// cached server-side, but the first valid calculation must not inherit the
// short metadata deadline.
export const HEAT_SINK_TIMEOUT_MS = 45_000;
export const DEFAULT_HEAT_SINK_PARAMETERS = Object.freeze({
  tau: 1.2,
  fiedlerWeight: 0.55,
  seamPermeability: 0.65,
});
const MAX_RETRIES = 1;
const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);
const API_KEY_STORAGE_KEY = "uhd.api-key";
const WORKSPACE_STORAGE_KEY = "uhd.workspace-id";

const runtimeGlobal = globalThis as typeof globalThis & {
  localStorage?: Storage;
  crypto?: Crypto;
  setTimeout: typeof setTimeout;
  clearTimeout: typeof clearTimeout;
};

export class ApiError extends Error {
  status: number;
  requestId: string | null;
  body: unknown;

  constructor(message: string, status: number, requestId: string | null, body: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.requestId = requestId;
    this.body = body;
  }
}

function arrayValue<T>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}

function normalizeCityExperience(payload: CityExperience): CityExperience {
  return {
    ...payload,
    exportArtifactIds: arrayValue(payload.exportArtifactIds),
    runSeedArtifactIds: arrayValue(payload.runSeedArtifactIds),
    starterScenarios: arrayValue(payload.starterScenarios),
    studyCards: arrayValue(payload.studyCards),
    availablePackageIds: arrayValue(payload.availablePackageIds),
  };
}

function normalizeCityOnboarding(payload: CityOnboardingContract): CityOnboardingContract {
  // Older local API processes can return a valid onboarding object without
  // newly-added collection fields. Normalize at the transport boundary so a
  // stale response cannot crash the city route during render.
  return {
    ...payload,
    capabilities: {
      catalog: Boolean(payload.capabilities?.catalog),
      boundary: Boolean(payload.capabilities?.boundary),
      spectral: Boolean(payload.capabilities?.spectral),
      actionReadiness: Boolean(payload.capabilities?.actionReadiness),
      thermal: Boolean(payload.capabilities?.thermal),
    },
    candidateEvidence: arrayValue(payload.candidateEvidence),
    checks: arrayValue(payload.checks),
    errors: arrayValue(payload.errors),
    warnings: arrayValue(payload.warnings),
    nextSteps: arrayValue(payload.nextSteps),
    onboardingGates: payload.onboardingGates ?? {},
  };
}

function normalizeCityMap(payload: CityMapData): CityMapData {
  return {
    ...payload,
    boundary: arrayValue(payload.boundary),
    heatZones: arrayValue(payload.heatZones),
    accessZones: arrayValue(payload.accessZones),
    actionReadinessGeojson: payload.actionReadinessGeojson ?? null,
    legend: arrayValue(payload.legend),
    highlights: arrayValue(payload.highlights),
    artifactPaths: arrayValue(payload.artifactPaths),
    thermalSources: arrayValue(payload.thermalSources),
    advancedLayers: arrayValue(payload.advancedLayers),
    layerProvenance: arrayValue(payload.layerProvenance),
    truthMode: payload.truthMode ? {
      ...payload.truthMode,
      notes: arrayValue(payload.truthMode.notes),
    } : payload.truthMode,
  };
}

function validMapBounds(value: unknown): value is CityMapData["bounds"] {
  if (!value || typeof value !== "object") return false;
  const bounds = value as Record<string, unknown>;
  const numbers = [bounds.minLng, bounds.minLat, bounds.maxLng, bounds.maxLat];
  return numbers.every((item) => typeof item === "number" && Number.isFinite(item))
    && (bounds.minLng as number) < (bounds.maxLng as number)
    && (bounds.minLat as number) < (bounds.maxLat as number);
}

function normalizeCityComparisonMap(payload: CityComparisonMapData, requestedCityId: string): CityComparisonMapData {
  const normalized = normalizeCityKey(requestedCityId);
  if (!payload || typeof payload !== "object" || normalizeCityKey(String(payload.cityId ?? "")) !== normalized) {
    throw new Error(`Comparison map identity mismatch: expected ${normalized}.`);
  }
  return {
    ...payload,
    cityId: normalized,
    cityName: typeof payload.cityName === "string" && payload.cityName.trim() ? payload.cityName : normalized,
    boundary: arrayValue(payload.boundary),
    heatZones: arrayValue(payload.heatZones),
    accessZones: arrayValue(payload.accessZones),
    bounds: validMapBounds(payload.bounds) ? payload.bounds : null,
    actionReadinessGeojson: payload.actionReadinessGeojson ?? null,
  };
}

function comparisonFromFullMap(payload: CityMapData, requestedCityId: string): CityComparisonMapData {
  const normalized = normalizeCityMap(payload);
  return normalizeCityComparisonMap({
    cityId: normalized.cityId,
    cityName: normalized.cityName,
    boundary: normalized.boundary,
    heatZones: normalized.heatZones,
    accessZones: normalized.accessZones,
    bounds: normalized.bounds,
    fullHeatZoneCount: normalized.fullHeatZoneCount,
    fullAccessZoneCount: normalized.fullAccessZoneCount,
    displayFeatureLimit: normalized.displayFeatureLimit,
    actionReadinessGeojson: normalized.actionReadinessGeojson,
  }, requestedCityId);
}

function scoreClassFor(value: number, properties: Record<string, unknown>): string {
  const explicit = properties.priority_class ?? properties.scoreClass;
  if (typeof explicit === "string" && explicit.trim()) return explicit;
  return value >= 70 ? "high" : value >= 40 ? "medium" : "watch";
}

function comparisonFromStaticMap(payload: CityMapData, requestedCityId: string): CityComparisonMapData {
  const normalized = normalizeCityMap(payload);
  const heatZones = (normalized.heatGeojson?.features ?? []).flatMap((feature, index) => {
    const geometry = feature.geometry as { coordinates?: unknown } | null | undefined;
    const points = firstCoordinateRing(geometry?.coordinates);
    const properties = feature.properties ?? {};
    const rawScore = properties.priority ?? properties.score ?? properties.cheegerPriority;
    const score = typeof rawScore === "number" && Number.isFinite(rawScore) ? rawScore : Number(rawScore);
    if (!points.length || !Number.isFinite(score)) return [];
    return [{
      id: String(feature.id ?? properties.id ?? `heat-${index}`),
      label: typeof properties.label === "string" ? properties.label : `Heat-priority cell ${index + 1}`,
      score,
      scoreClass: scoreClassFor(score, properties),
      points: points.map(([x, y]) => ({ x, y })),
      properties,
    } satisfies CityMapData["heatZones"][number]];
  });
  return normalizeCityComparisonMap({
    cityId: normalized.cityId,
    cityName: normalized.cityName,
    boundary: normalized.boundary,
    heatZones,
    accessZones: [],
    bounds: normalized.bounds,
    fullHeatZoneCount: normalized.fullHeatZoneCount ?? heatZones.length,
    fullAccessZoneCount: normalized.fullAccessZoneCount ?? 0,
    displayFeatureLimit: normalized.displayFeatureLimit,
    actionReadinessGeojson: normalized.actionReadinessGeojson,
  }, requestedCityId);
}

function staticCityAssetUrl(cityId: string, relativePath: string): string {
  const scoped = relativePath.replace(/^data\/cities\/[A-Za-z0-9_-]+\//, "");
  return `/city-data/${encodeURIComponent(cityId)}/${scoped.split("/").map(encodeURIComponent).join("/")}`;
}

type Coordinate = [number, number];
const MAX_STATIC_BOUNDARY_POINTS = 6000;

function coordinatePoints(value: unknown, output: Coordinate[] = []): Coordinate[] {
  if (!Array.isArray(value)) return output;
  if (value.length >= 2 && typeof value[0] === "number" && typeof value[1] === "number") {
    output.push([value[0], value[1]]);
    return output;
  }
  for (const child of value) coordinatePoints(child, output);
  return output;
}

function firstCoordinateRing(value: unknown): Coordinate[] {
  if (!Array.isArray(value) || value.length === 0) return [];
  if (value.every((item) => Array.isArray(item) && item.length >= 2 && typeof item[0] === "number" && typeof item[1] === "number")) {
    return value.map((item) => [item[0], item[1]] as Coordinate);
  }
  for (const child of value) {
    const ring = firstCoordinateRing(child);
    if (ring.length) return ring;
  }
  return [];
}

function boundaryGeometryPoints(boundary: GeoJsonFeatureCollection | null): { bounds: CityMapData["bounds"]; ring: Coordinate[] } {
  const all: Coordinate[] = [];
  let ring: Coordinate[] = [];
  for (const feature of boundary?.features ?? []) {
    const geometry = feature.geometry as { coordinates?: unknown } | null | undefined;
    if (!geometry?.coordinates) continue;
    coordinatePoints(geometry.coordinates, all);
    if (!ring.length) ring = firstCoordinateRing(geometry.coordinates);
  }
  if (!all.length) return { bounds: null, ring };
  return {
    bounds: {
      minLng: Math.min(...all.map(([lng]) => lng)),
      minLat: Math.min(...all.map(([, lat]) => lat)),
      maxLng: Math.max(...all.map(([lng]) => lng)),
      maxLat: Math.max(...all.map(([, lat]) => lat)),
    },
    ring,
  };
}

function sampleBoundaryRing(value: unknown, stride: number): unknown {
  if (!Array.isArray(value) || value.length === 0) return value;
  if (value.every((item) => Array.isArray(item) && item.length >= 2 && typeof item[0] === "number" && typeof item[1] === "number")) {
    if (stride <= 1 || value.length <= 2) return value;
    const sampled = value.filter((_, index) => index % stride === 0);
    const last = value[value.length - 1];
    if (sampled[sampled.length - 1] !== last) sampled.push(last);
    if (sampled[0] !== sampled[sampled.length - 1]) sampled.push(sampled[0]);
    // GeoJSON polygon rings must retain at least three distinct vertices and
    // a closing coordinate. A large MultiPolygon often contains tiny islands
    // whose rings would otherwise collapse to [first, last] when the shared
    // display stride is applied.
    const minimumRingLength = value[0] === last ? 4 : 3;
    if (sampled.length < minimumRingLength) return value;
    return sampled;
  }
  return value.map((child) => sampleBoundaryRing(child, stride));
}

function boundedBoundaryForDisplay(boundary: GeoJsonFeatureCollection | null): GeoJsonFeatureCollection | null {
  if (!boundary) return null;
  const allPoints = boundaryGeometryPoints(boundary).bounds ? coordinatePoints(
    boundary.features.map((feature) => (feature.geometry as { coordinates?: unknown } | null | undefined)?.coordinates),
  ) : [];
  const stride = Math.max(1, Math.ceil(allPoints.length / MAX_STATIC_BOUNDARY_POINTS));
  if (stride <= 1) return boundary;
  return {
    ...boundary,
    features: boundary.features.map((feature) => {
      const geometry = feature.geometry as { type?: unknown; coordinates?: unknown } | null | undefined;
      if (!geometry || !("coordinates" in geometry)) return feature;
      return {
        ...feature,
        geometry: {
          ...geometry,
          coordinates: sampleBoundaryRing(geometry.coordinates, stride),
        },
      };
    }),
  } as GeoJsonFeatureCollection;
}

async function fetchStaticCityMapFallback(cityId: string, signal?: AbortSignal): Promise<CityMapData> {
  // The manifest is preferred, but the boundary path is part of the generic
  // city asset contract and lets a deployment recover even when a stale build
  // omitted only the manifest file. Never invent a city-specific URL here.
  const manifestResponse = await fetch(`/city-data/${encodeURIComponent(cityId)}/metadata/map_layers.json`, { signal });
  if (manifestResponse.status === 402) {
    // A payment/deployment gateway response is not a missing manifest. Stop
    // probing candidate files so the shared resolver can move to its bounded
    // API fallback without consuming a long sequence of identical failures.
    throw new ApiError("Static city manifest was rejected by the asset gateway.", 402, null, null);
  }
  let manifest: { cityId?: string; boundary?: string; layers?: Record<string, string>; thermalDisplayManifest?: string };
  try {
    const contentType = manifestResponse.headers.get("content-type") ?? "";
    manifest = manifestResponse.ok && (contentType.includes("json") || contentType.includes("geo+json"))
      ? await manifestResponse.json() as { cityId?: string; boundary?: string; layers?: Record<string, string>; thermalDisplayManifest?: string }
      : { cityId, boundary: `data/cities/${cityId}/boundary/municipal_boundary.geojson`, layers: {} };
  } catch {
    manifest = { cityId, boundary: `data/cities/${cityId}/boundary/municipal_boundary.geojson`, layers: {} };
  }
  const loadGeojson = async (relativePaths: Array<string | undefined>): Promise<{ path: string; payload: GeoJsonFeatureCollection } | null> => {
    for (const relativePath of relativePaths) {
      if (!relativePath) continue;
      try {
        const response = await fetch(staticCityAssetUrl(cityId, relativePath), { signal, headers: { Accept: "application/geo+json, application/json" } });
        if (!response.ok) continue;
        // Do not trust the CDN content-type. Vercel can serve a .geojson file
        // as application/octet-stream during a clean deployment. The JSON
        // shape, not the MIME label, is the contract we can validate.
        let payload: unknown;
        try {
          payload = await response.json();
        } catch {
          continue;
        }
        const candidate = payload as { type?: unknown; features?: unknown[] } | null;
        if (candidate?.type === "FeatureCollection" && Array.isArray(candidate.features)) {
          return { path: relativePath, payload: candidate as GeoJsonFeatureCollection };
        }
      } catch (error) {
        if (signal?.aborted) throw error;
      }
    }
    return null;
  };
  // The generated manifest is the primary source. These semantic fallbacks
  // make a partially staged or older deployment recover without city-specific
  // logic; every path is still city-scoped and must pass GeoJSON validation.
  const boundaryResult = await loadGeojson([
    manifest.boundary,
    `data/cities/${cityId}/boundary/municipal_boundary.geojson`,
  ]);
  const heatResult = await loadGeojson([
    manifest.layers?.cheeger,
    `data/cities/${cityId}/overlays/cheeger_bottleneck.geojson`,
    `data/cities/${cityId}/overlays/graph_cells.geojson`,
  ]);
  const coolingResult = await loadGeojson([
    manifest.layers?.coolingAccess,
    `data/cities/${cityId}/overlays/cooling_access.geojson`,
    `data/cities/${cityId}/overlays/graph_cells.geojson`,
  ]);
  const observedHeatResult = await loadGeojson([
    manifest.layers?.observedHeat,
    `data/cities/${cityId}/overlays/observed_heat.geojson`,
    `data/cities/${cityId}/overlays/heatmap_candidate.geojson`,
  ]);
  const fiedlerResult = await loadGeojson([
    manifest.layers?.fiedlerPartition,
    `data/cities/${cityId}/overlays/fiedler_partition.geojson`,
  ]);
  const actionResult = await loadGeojson([
    manifest.layers?.actionReadiness,
    `data/cities/${cityId}/overlays/generated/action_readiness.geojson`,
    `data/cities/${cityId}/overlays/action_readiness.geojson`,
  ]);
  // Thermal rasters are intentionally not shipped to the serverless function.
  // The build produces the same bounded, boundary-masked GeoJSON that the
  // Python map contract uses, then the browser loads it as a first-class
  // evidence source. This keeps local static-first mode and clean deployments
  // on one contract instead of making the evidence tab depend on API uptime.
  let thermalSources: CityMapData["thermalSources"] = [];
  const thermalManifestPath = manifest.thermalDisplayManifest
    ?? `data/cities/${cityId}/metadata/thermal_display_manifest.json`;
  try {
    const thermalManifestResponse = await fetch(staticCityAssetUrl(cityId, thermalManifestPath), { signal, headers: { Accept: "application/json" } });
    if (thermalManifestResponse.ok) {
      const thermalManifest = await thermalManifestResponse.json() as { sources?: unknown };
      const entries = Array.isArray(thermalManifest.sources) ? thermalManifest.sources : [];
      thermalSources = (await Promise.all(entries.map(async (entry) => {
        if (!entry || typeof entry !== "object") return null;
        const source = entry as Record<string, unknown>;
        const surfacePath = typeof source.surfacePath === "string" ? source.surfacePath : undefined;
        const corridorPath = typeof source.corridorPath === "string" ? source.corridorPath : undefined;
        if (!surfacePath) return null;
        const [surfaceResult, corridorResult] = await Promise.all([
          loadGeojson([surfacePath]),
          loadGeojson([corridorPath]),
        ]);
        if (!surfaceResult) return null;
        const empty: GeoJsonFeatureCollection = { type: "FeatureCollection", features: [] };
        return {
          ...source,
          surfaceGeojson: surfaceResult.payload,
          corridorGeojson: corridorResult?.payload ?? empty,
        } as CityMapData["thermalSources"][number];
      }))).filter((source): source is CityMapData["thermalSources"][number] => source !== null);
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    // Thermal display assets are optional for upload-first/review cities. The
    // map remains truthful by showing the available layers and explicit
    // fallback language rather than failing the entire atlas.
  }
  const boundary = boundaryResult?.payload ?? null;
  const heat = heatResult?.payload ?? null;
  const cooling = coolingResult?.payload ?? null;
  const observedHeat = observedHeatResult?.payload ?? null;
  const fiedlerPartition = fiedlerResult?.payload ?? null;
  const action = actionResult?.payload ?? null;
  if (!boundary && !heat && !cooling && !observedHeat && !fiedlerPartition && !action) {
    throw new Error(`Static city package unavailable for ${cityId}; no boundary or registered map layer was served.`);
  }
  const overlayUrl = (relativePath: string | undefined) => relativePath ? staticCityAssetUrl(cityId, relativePath) : null;
  const overlayAssets = {
    cheegerUrl: heatResult ? overlayUrl(heatResult.path) : null,
    coolingAccessUrl: coolingResult ? overlayUrl(coolingResult.path) : null,
    actionReadinessUrl: actionResult ? overlayUrl(actionResult.path) : null,
    observedHeatUrl: observedHeatResult ? overlayUrl(observedHeatResult.path) : null,
    fiedlerPartitionUrl: fiedlerResult ? overlayUrl(fiedlerResult.path) : null,
  };
  const boundaryGeometry = boundaryGeometryPoints(boundary);
  const coordinatePoints = boundaryGeometry.ring;
  const bounds = boundaryGeometry.bounds;
  const displayBoundary = boundedBoundaryForDisplay(boundary);
  const empty: GeoJsonFeatureCollection = { type: "FeatureCollection", features: [] };
  return normalizeCityMap({
    cityId: manifest.cityId ?? cityId,
    cityName: manifest.cityId ?? cityId,
    viewBox: { width: 1000, height: 1000 },
    boundary: coordinatePoints.map(([x, y]) => ({ x, y })),
    heatZones: [],
    accessZones: [],
    legend: [],
    highlights: [],
    artifactPaths: [],
    bounds,
    studyAreaGeojson: displayBoundary,
    boundaryGeojson: displayBoundary,
    heatGeojson: heat ?? empty,
    accessGeojson: cooling ?? empty,
    actionReadinessGeojson: action,
    overlayAssets,
    fiedlerPartitionGeojson: fiedlerPartition,
    observedHeatGeojson: observedHeat,
    thermalSources,
    advancedLayers: [],
    liveThermalAdapter: {
      status: "unavailable", headline: "API unavailable", detail: "The atlas is using bundled city assets because the API response was rejected.", providerTargets: [], lastUpdated: null, lastAttemptedAt: null, latestSceneCapturedAt: null, latestSourceLabel: null, activeSourceCount: 0, autoRefreshEnabled: false, autoRefreshAvailable: false, refreshIntervalSec: null, usingBackupData: false, backupAvailable: false,
    },
    truthMode: { headline: "Bundled asset fallback", interpretationStatus: "derived", methodology: "Bundled city GeoJSON assets are displayed after the API map contract was rejected.", caution: thermalSources.length ? "Thermal evidence is a bounded, boundary-masked display export from the registered source metadata." : "Thermal evidence is not registered in this city's browser package.", notes: ["Scenario evidence is shown only when a bundled action-readiness asset exists."] },
    layerProvenance: [],
    narrative: "Showing bundled boundary and evidence assets while the map API is unavailable.",
  });
}

function normalizePlanningReadiness(payload: PlanningReadiness): PlanningReadiness {
  return { ...payload, checks: arrayValue(payload.checks) };
}

function normalizeTrustAudit(payload: TrustAudit): TrustAudit {
  return {
    ...payload,
    benchmarkProtocol: arrayValue(payload.benchmarkProtocol),
    reproducibilityManifest: arrayValue(payload.reproducibilityManifest),
    provenanceAudit: arrayValue(payload.provenanceAudit),
    notes: arrayValue(payload.notes),
  };
}

function sleep(ms: number) {
  return new Promise((resolve) => runtimeGlobal.setTimeout(resolve, ms));
}

function readStoredValue(key: string): string | null {
  try {
    return runtimeGlobal.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeStoredValue(key: string, value: string | null): void {
  try {
    if (value === null || value.trim() === "") {
      runtimeGlobal.localStorage?.removeItem(key);
      return;
    }
    runtimeGlobal.localStorage?.setItem(key, value);
  } catch {
    // Ignore storage failures to keep API requests functional in privacy-restricted contexts.
  }
}

function makeRequestId() {
  if (runtimeGlobal.crypto?.randomUUID) {
    return runtimeGlobal.crypto.randomUUID();
  }
  return `uhd-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function mergeHeaders(init?: RequestInit): Headers {
  const headers = new Headers(init?.headers ?? {});
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const apiKey = readStoredValue(API_KEY_STORAGE_KEY);
  const workspaceId = readStoredValue(WORKSPACE_STORAGE_KEY);
  if (apiKey && !headers.has("x-api-key")) {
    headers.set("x-api-key", apiKey);
  }
  if (workspaceId && !headers.has("x-workspace-id")) {
    headers.set("x-workspace-id", workspaceId);
  }
  if (!headers.has("x-request-id")) {
    headers.set("x-request-id", makeRequestId());
  }
  return headers;
}

function shouldRetry(method: string, errorOrStatus: Error | number, attempt: number): boolean {
  if (attempt >= MAX_RETRIES) {
    return false;
  }
  const isSafe = method === "GET" || method === "HEAD";
  if (!isSafe) {
    return false;
  }
  if (typeof errorOrStatus === "number") {
    return RETRYABLE_STATUS.has(errorOrStatus);
  }
  return errorOrStatus.name === "AbortError" || errorOrStatus instanceof TypeError;
}

async function fetchJson<T>(path: string, init?: RequestInit, timeoutMs = API_TIMEOUT_MS): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  const headers = mergeHeaders(init);
  const requestInit = { ...init, method, headers };
  const externalSignal = init?.signal;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    if (externalSignal?.aborted) {
      throw new DOMException("Request cancelled", "AbortError");
    }
    const controller = new AbortController();
    let timedOut = false;
    const cancelFromCaller = () => controller.abort();
    externalSignal?.addEventListener("abort", cancelFromCaller, { once: true });
    const timeout = runtimeGlobal.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    try {
      const response = await fetch(`${API_BASE_URL}${path}`, {
        ...requestInit,
        signal: controller.signal,
      });
      runtimeGlobal.clearTimeout(timeout);

      if (!response.ok) {
        let body: unknown = null;
        try {
          body = await response.json();
        } catch {
          body = null;
        }
        if (shouldRetry(method, response.status, attempt)) {
          await sleep(120 * (attempt + 1));
          continue;
        }
        throw new ApiError(
          `Request failed with status ${response.status}`,
          response.status,
          response.headers.get("x-request-id"),
          body,
        );
      }

      return response.json() as Promise<T>;
    } catch (error) {
      runtimeGlobal.clearTimeout(timeout);
      const cancelledByCaller = Boolean(externalSignal?.aborted && !timedOut);
      const normalized = timedOut
        ? new Error(`Request timed out after ${Math.round(timeoutMs / 1000)} seconds: ${path}`)
        : error instanceof Error
          ? error
          : new Error("Unknown fetch error");
      if (cancelledByCaller) {
        throw normalized;
      }
      if (shouldRetry(method, normalized, attempt)) {
        lastError = normalized;
        await sleep(120 * (attempt + 1));
        continue;
      }
      throw normalized;
    } finally {
      externalSignal?.removeEventListener("abort", cancelFromCaller);
    }
  }

  throw lastError ?? new Error("Request failed after retries");
}

type PublicComputationValue = string | number | boolean | null | undefined;

/**
 * Execute a deterministic, non-persistent calculation through an idempotent
 * GET contract. This keeps public tools compatible with default-deny mutation
 * auth, serverless cold starts, retries, and horizontally scaled runtimes.
 */
function fetchPublicComputation<T>(
  path: string,
  parameters: Record<string, PublicComputationValue>,
  timeoutMs = PUBLIC_COMPUTATION_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<T> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(parameters)) {
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      query.set(key, String(value));
    }
  }
  const serialized = query.toString();
  const suffix = serialized ? `?${serialized}` : "";
  return fetchJson<T>(`${path}${suffix}`, { method: "GET", signal }, timeoutMs);
}

export function configureApiAccess(input: { apiKey?: string | null; workspaceId?: string | null }) {
  if (input.apiKey !== undefined) {
    writeStoredValue(API_KEY_STORAGE_KEY, input.apiKey ?? null);
  }
  if (input.workspaceId !== undefined) {
    writeStoredValue(WORKSPACE_STORAGE_KEY, input.workspaceId ?? null);
  }
}

export function clearApiAccess() {
  writeStoredValue(API_KEY_STORAGE_KEY, null);
  writeStoredValue(WORKSPACE_STORAGE_KEY, null);
}

export function getApiAccessSnapshot(): { apiKey: string; workspaceId: string } {
  return {
    apiKey: readStoredValue(API_KEY_STORAGE_KEY) ?? "",
    workspaceId: readStoredValue(WORKSPACE_STORAGE_KEY) ?? "default",
  };
}

export async function getAuthSession(): Promise<AuthSession> {
  return fetchJson<AuthSession>("/v1/auth/session");
}

export async function listWorkspaces(): Promise<WorkspaceMembership[]> {
  return fetchJson<WorkspaceMembership[]>("/v1/workspaces");
}

export async function listCities(): Promise<CityProfile[]> {
  try {
    const payload = await fetchJson<{ cities: CityProfile[] }>("/v1/cities");
    if (!Array.isArray(payload.cities) || payload.cities.length === 0) {
      throw new Error("The city API returned an empty catalog");
    }
    // A successful but stale API deployment must not hide a newly registered
    // city. Keep API readiness authoritative for identities it knows, while
    // reconciling any catalog identities missing from that response from the
    // same canonical build-time catalog used by the offline fallback.
    const apiById = new Map(payload.cities.map((city) => [city.id, city]));
    const missingCanonicalCities = CITY_CATALOG.filter((city) => !apiById.has(city.id));
    return [...payload.cities, ...missingCanonicalCities];
  } catch (apiError) {
    // The catalog is generated from data/city_catalog.json during every build.
    // It keeps the directory usable during a transient/API deployment failure
    // without inventing or duplicating city metadata. Detail routes still
    // surface their own API errors if the backend remains unavailable.
    try {
      // This fallback is part of the loading path, so it must have the same
      // bounded behavior as API requests. A stalled static asset request used
      // to leave the city directory in a perpetual loading state.
      const controller = new AbortController();
      const timeout = runtimeGlobal.setTimeout(() => controller.abort(), API_TIMEOUT_MS);
      let response: Response;
      try {
        response = await fetch("/city-catalog.json", { cache: "no-store", signal: controller.signal });
      } finally {
        runtimeGlobal.clearTimeout(timeout);
      }
      if (!response.ok) throw new Error(`Static city catalog request failed with status ${response.status}`);
      const payload = await response.json() as { cities?: CityProfile[] };
      if (!Array.isArray(payload.cities) || payload.cities.length === 0) throw new Error("Static city catalog was empty");
      return payload.cities.map((city) => ({
        ...city,
        status: city.bundled ? "Ready" : city.releaseStage === "validated_review" || city.reviewCandidateAvailable ? "Validated review" : "Research",
        description: city.description ?? "",
      }));
    } catch {
      // The catalog is also bundled into the application module. This final
      // synchronous fallback keeps the directory usable when both the API and
      // the separately staged static asset are temporarily unavailable.
      return CITY_CATALOG.map((city) => ({
        ...city,
        releaseStage: city.bundled ? "bundled" : "upload_first",
        reviewCandidateAvailable: false,
      }));
    }
  }
}

export async function getCity(cityId: string, signal?: AbortSignal): Promise<CityProfile> {
  const normalized = normalizeCityKey(cityId);
  try {
    return await fetchJson<CityProfile>(`/v1/cities/${encodeURIComponent(normalized)}`, { signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    const fallback = CITY_CATALOG.find((city) => city.id === normalized);
    if (fallback) {
      return {
        ...fallback,
        boundaryAvailable: false,
        releaseStage: fallback.bundled ? "bundled" : "upload_first",
        reviewCandidateAvailable: false,
        metadataStatus: {
          population: { status: fallback.population === "Not registered" ? "unavailable" : "registered", value: fallback.population === "Not registered" ? null : fallback.population, reason: fallback.population === "Not registered" ? "Population is not registered in the canonical city profile; no value is inferred." : "Population is registered in the canonical city catalog." },
          baselineTempC: { status: fallback.baselineTempC == null ? "unavailable" : "registered", value: fallback.baselineTempC, reason: fallback.baselineTempC == null ? "Baseline heat is not registered in the canonical city profile; no value is inferred." : "Baseline heat is registered in the canonical city catalog." },
          canopyCoverage: { status: fallback.canopyCoverage === "Not registered" || fallback.canopyCoverage === "Unknown" ? "unavailable" : "registered", value: fallback.canopyCoverage === "Not registered" || fallback.canopyCoverage === "Unknown" ? null : fallback.canopyCoverage, reason: fallback.canopyCoverage === "Not registered" || fallback.canopyCoverage === "Unknown" ? "Canopy coverage is not registered in the canonical city profile; no value is inferred." : "Canopy coverage is registered in the canonical city catalog." },
        },
      };
    }
    throw error;
  }
}

export async function getCityOnboardingContract(cityId: string, signal?: AbortSignal): Promise<CityOnboardingContract> {
  return normalizeCityOnboarding(await fetchJson<CityOnboardingContract>(`/v1/cities/${encodeURIComponent(normalizeCityKey(cityId))}/onboarding-contract`, { signal }));
}

export async function getAddressAdviceContext(cityId: string): Promise<AddressAdviceContext> {
  return fetchJson<AddressAdviceContext>(`/v1/address-advice/cities/${encodeURIComponent(normalizeCityKey(cityId))}`);
}

export async function listCityExperiences(): Promise<CityExperience[]> {
  const payload = await fetchJson<CityExperience[]>("/v1/city-experiences");
  return arrayValue<CityExperience>(payload).map(normalizeCityExperience);
}

export async function listBundledPackages(): Promise<BundledPackage[]> {
  return fetchJson<BundledPackage[]>("/v1/bundled-packages");
}

export async function getBundledPackage(packageId: string): Promise<BundledPackage> {
  return fetchJson<BundledPackage>(`/v1/bundled-packages/${encodeURIComponent(packageId)}`);
}

export async function validateBundledPackage(packageId: string): Promise<PackageValidation> {
  return fetchJson<PackageValidation>(`/v1/bundled-packages/${encodeURIComponent(packageId)}/validate`);
}

export async function getCityExperience(cityId: string, signal?: AbortSignal): Promise<CityExperience> {
  return normalizeCityExperience(await fetchJson<CityExperience>(`/v1/cities/${encodeURIComponent(normalizeCityKey(cityId))}/experience`, { signal }));
}

export async function getCityMap(cityId: string, signal?: AbortSignal): Promise<CityMapData> {
  const normalized = normalizeCityKey(cityId);
  // Local and deployed browsers must use the same map resolution order. The
  // immutable city package is the canonical visual source in every runtime;
  // the API is only a bounded compatibility fallback for a missing/partial
  // static package. Keeping this order identical prevents local success from
  // masking a deployment asset omission and makes failures reproducible.
  let staticError: unknown;
  try {
    return await fetchStaticCityMapFallback(normalized, signal);
  } catch (error) {
    if (signal?.aborted) throw error;
    staticError = error;
  }
  try {
    return normalizeCityMap(await fetchJson<CityMapData>(`/v1/cities/${encodeURIComponent(normalized)}/map`, { signal }, CITY_MAP_TIMEOUT_MS));
  } catch (error) {
    // Some API runtimes reject the full atlas response with 402 before the
    // application handler runs. Preserve a useful, honest atlas by using the
    // bounded comparison contract, then retry the same static package path.
    if (!(error instanceof ApiError) || error.status !== 402 || signal?.aborted) {
      throw staticError ?? error;
    }
    let comparison: CityComparisonMapData;
    try {
      comparison = await getCityComparisonMap(normalized, signal);
    } catch (comparisonError) {
      if (signal?.aborted) throw comparisonError;
      return fetchStaticCityMapFallback(normalized, signal);
    }
    const boundaryGeojson: GeoJsonFeatureCollection | null = comparison.boundary.length >= 3
      ? { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Polygon", coordinates: [[...comparison.boundary, comparison.boundary[0]]] }, properties: {} }] }
      : null;
    const emptyGeojson: GeoJsonFeatureCollection = { type: "FeatureCollection", features: [] };
    return normalizeCityMap({
      cityId: comparison.cityId,
      cityName: comparison.cityName,
      viewBox: { width: 1000, height: 1000 },
      boundary: comparison.boundary,
      heatZones: comparison.heatZones,
      accessZones: comparison.accessZones,
      fullHeatZoneCount: comparison.fullHeatZoneCount,
      fullAccessZoneCount: comparison.fullAccessZoneCount,
      displayFeatureLimit: comparison.displayFeatureLimit,
      legend: [],
      highlights: [],
      artifactPaths: [],
      bounds: comparison.bounds,
      studyAreaGeojson: boundaryGeojson,
      boundaryGeojson,
      heatGeojson: emptyGeojson,
      accessGeojson: emptyGeojson,
      actionReadinessGeojson: comparison.actionReadinessGeojson ?? emptyGeojson,
      fiedlerPartitionGeojson: null,
      thermalSources: [],
      advancedLayers: [],
      liveThermalAdapter: {
        status: "unavailable",
        headline: "Full atlas payload unavailable",
        detail: "The deployment rejected the full map response (402). Boundary and scenario evidence remain available through the bounded comparison contract.",
        providerTargets: [],
        lastUpdated: null,
        lastAttemptedAt: null,
        latestSceneCapturedAt: null,
        latestSourceLabel: null,
        activeSourceCount: 0,
        autoRefreshEnabled: false,
        autoRefreshAvailable: false,
        refreshIntervalSec: null,
        usingBackupData: false,
        backupAvailable: false,
      },
      truthMode: {
        headline: "Bounded comparison fallback",
        interpretationStatus: "derived",
        methodology: "The atlas is using the bounded comparison response after the full atlas response was rejected by the deployment.",
        caution: "Thermal and optional context layers are unavailable in this fallback state.",
        notes: ["Scenario action-readiness geometry remains available."],
      },
      layerProvenance: [],
      narrative: "Showing the bounded city boundary and scenario evidence because the full atlas response was rejected by the deployment.",
    });
  }
}

export async function getCityComparisonMap(cityId: string, signal?: AbortSignal): Promise<CityComparisonMapData> {
  const normalized = normalizeCityKey(cityId);
  const comparisonPath = `/v1/cities/${encodeURIComponent(normalized)}/map/comparison`;
  const payload = await fetchJson<CityComparisonMapData>(comparisonPath, { signal }, CITY_MAP_TIMEOUT_MS);
  const comparison = normalizeCityComparisonMap(payload, normalized);

  // The comparison endpoint is intentionally bounded, but older API workers
  // and CDN caches can return a valid-shaped empty payload after a city package
  // has been released. Reconcile once against the canonical full-map contract
  // before declaring that the city has no comparison geometry. This is city-
  // agnostic and never synthesizes or relocates evidence.
  if (comparison.bounds && comparison.heatZones.length > 0) return comparison;
  try {
    const fullMap = await fetchJson<CityMapData>(`/v1/cities/${encodeURIComponent(normalized)}/map`, { signal }, CITY_MAP_TIMEOUT_MS);
    const reconciled = comparisonFromFullMap(fullMap, normalized);
    if (reconciled.bounds && reconciled.heatZones.length > 0) return reconciled;
  } catch (error) {
    if (signal?.aborted) throw error;
    // Keep the original, honest empty comparison response when the optional
    // reconciliation request is unavailable. The UI can then distinguish a
    // genuine no-geometry city from a transport failure.
  }
  try {
    // Vercel deliberately excludes raw overlay GeoJSON from the Python
    // function bundle to stay below the Lambda limit. Those same immutable,
    // city-scoped files are shipped under /city-data for the browser. Use
    // them as the final bounded comparison source, without downloading or
    // synthesizing geometry from another city.
    const staticMap = await fetchStaticCityMapFallback(normalized, signal);
    const reconciled = comparisonFromStaticMap(staticMap, normalized);
    if (reconciled.bounds && reconciled.heatZones.length > 0) return reconciled;
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  return comparison;
}

export async function getMitigationLabBaseline(cityId = "custom"): Promise<MitigationLabBaseline> {
  return fetchJson<MitigationLabBaseline>(`/v1/mitigation-lab/baselines/${encodeURIComponent(normalizeCityKey(cityId))}`);
}

export async function getMitigationLabGraphBaseline(): Promise<MitigationLabGraphBaseline> {
  return fetchJson<MitigationLabGraphBaseline>("/v1/mitigation-lab/graph-baseline");
}

export async function getMitigationLabGraphDelta(redundantLinks: number): Promise<MitigationLabGraphDelta> {
  return fetchPublicComputation<MitigationLabGraphDelta>(
    "/v1/mitigation-lab/graph-delta/preview",
    { redundantLinks },
  );
}

export type HeatSinkAnalysisParameters = {
  cityId?: string;
  tau?: number;
  fiedlerWeight?: number;
  seamPermeability?: number;
};

function normalizedHeatSinkParameters(params?: HeatSinkAnalysisParameters) {
  return {
    cityId: normalizeCityKey(params?.cityId ?? "boston"),
    tau: params?.tau ?? DEFAULT_HEAT_SINK_PARAMETERS.tau,
    fiedlerWeight: params?.fiedlerWeight ?? DEFAULT_HEAT_SINK_PARAMETERS.fiedlerWeight,
    seamPermeability: params?.seamPermeability ?? DEFAULT_HEAT_SINK_PARAMETERS.seamPermeability,
  };
}

export function heatSinkAnalysisQueryKey(params?: HeatSinkAnalysisParameters) {
  const normalized = normalizedHeatSinkParameters(params);
  return [
    "heat-sink-analysis",
    normalized.cityId,
    normalized.tau,
    normalized.fiedlerWeight,
    normalized.seamPermeability,
  ] as const;
}

export async function getHeatSinkAnalysis(
  params?: HeatSinkAnalysisParameters,
  signal?: AbortSignal,
): Promise<HeatSinkAnalysisPayload> {
  const normalized = normalizedHeatSinkParameters(params);
  const query = new URLSearchParams();
  query.set("cityId", normalized.cityId);
  query.set("tau", String(normalized.tau));
  query.set("fiedlerWeight", String(normalized.fiedlerWeight));
  query.set("seamPermeability", String(normalized.seamPermeability));
  return fetchJson<HeatSinkAnalysisPayload>(
    `/v1/heat-sink-analysis?${query.toString()}`,
    { signal },
    HEAT_SINK_TIMEOUT_MS,
  );
}

export async function getCityLiveThermal(cityId: string, signal?: AbortSignal): Promise<CityLiveThermalAdapter> {
  return fetchJson<CityLiveThermalAdapter>(`/v1/cities/${encodeURIComponent(normalizeCityKey(cityId))}/live-thermal`, { signal });
}

export async function enableCityLiveThermal(cityId: string) {
  return fetchJson(`/v1/cities/${encodeURIComponent(normalizeCityKey(cityId))}/live-thermal/enable`, {
    method: "POST",
  });
}

export async function disableCityLiveThermal(cityId: string) {
  return fetchJson(`/v1/cities/${encodeURIComponent(normalizeCityKey(cityId))}/live-thermal/disable`, {
    method: "POST",
  });
}

export async function refreshCityLiveThermal(cityId: string) {
  return fetchJson(`/v1/cities/${encodeURIComponent(normalizeCityKey(cityId))}/live-thermal/refresh`, {
    method: "POST",
  });
}

export async function getCityReadiness(cityId: string, signal?: AbortSignal): Promise<PlanningReadiness> {
  return normalizePlanningReadiness(await fetchJson<PlanningReadiness>(`/v1/cities/${encodeURIComponent(normalizeCityKey(cityId))}/readiness`, { signal }));
}

export async function getCityPlannerValidation(cityId: string, signal?: AbortSignal): Promise<PlannerValidation> {
  return fetchJson<PlannerValidation>(`/v1/cities/${encodeURIComponent(normalizeCityKey(cityId))}/planner-validation`, { signal });
}

export async function getCityBenchmarkSuite(cityId: string, signal?: AbortSignal): Promise<BenchmarkSuite> {
  return fetchJson<BenchmarkSuite>(`/v1/cities/${encodeURIComponent(normalizeCityKey(cityId))}/benchmarks`, { signal });
}

export async function getCityTrustAudit(cityId: string, signal?: AbortSignal): Promise<TrustAudit> {
  return normalizeTrustAudit(await fetchJson<TrustAudit>(`/v1/cities/${encodeURIComponent(normalizeCityKey(cityId))}/trust-audit`, { signal }));
}

export async function registerCityData(
  cityId: string,
  input: {
    thermalInputsRegistered: boolean;
    artifactBundleRegistered: boolean;
    bottleneckOverlayRegistered: boolean;
    coolingOverlayRegistered: boolean;
    thermalInputsPath?: string | null;
    artifactBundlePath?: string | null;
    bottleneckOverlayPath?: string | null;
    coolingOverlayPath?: string | null;
  },
): Promise<CityDataRegistration> {
  return fetchJson<CityDataRegistration>(`/v1/cities/${encodeURIComponent(normalizeCityKey(cityId))}/data-registration`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function getCityDataRegistration(cityId: string, signal?: AbortSignal): Promise<CityDataRegistration> {
  return fetchJson<CityDataRegistration>(`/v1/cities/${encodeURIComponent(normalizeCityKey(cityId))}/data-registration`, { signal });
}

export async function uploadCityData(cityId: string, role: CityDataUploadRole, fileName: string, content: string): Promise<CityDataUploadResult> {
  return fetchJson<CityDataUploadResult>(`/v1/cities/${encodeURIComponent(normalizeCityKey(cityId))}/data-registration/upload`, {
    method: "POST",
    body: JSON.stringify({ role, fileName, content }),
  });
}

export async function getCitySpectral(cityId: string, signal?: AbortSignal): Promise<CitySpectral> {
  return fetchJson<CitySpectral>(`/v1/cities/${encodeURIComponent(normalizeCityKey(cityId))}/spectral`, { signal });
}

export async function onboardCity(input: CityOnboardingInput): Promise<CityOnboardingResult> {
  const isUpload = input.boundarySource === "upload";
  const isCatalog = input.boundarySource === "catalog";
  return fetchJson("/v1/cities/onboard", {
    method: "POST",
    body: JSON.stringify({
      cityId: input.cityId,
      name: input.name,
      region: input.region,
      population: input.population,
      boundarySource: input.boundarySource,
      notes: input.notes,
      jurisdictionId: input.jurisdictionId,
      jurisdictionType: input.jurisdictionType,
      boundary_path: isCatalog ? input.boundaryPath || null : null,
      boundary_file_name: isUpload ? input.boundaryFileName : null,
      boundary_geojson_text: isUpload ? input.boundaryGeojsonText : null,
    }),
  });
}

async function fetchStaticSpatialScenario(cityId: string, signal?: AbortSignal): Promise<ScenarioRecord | null> {
  const response = await fetch("/scenario-spatial-catalog.json", { signal });
  if (!response.ok) return null;
  const payload = await response.json() as { cities?: Record<string, { defaultScenario?: unknown }> };
  const candidate = payload.cities?.[normalizeCityKey(cityId)]?.defaultScenario;
  if (!candidate || typeof candidate !== "object") return null;
  const scenario = candidate as ScenarioRecord;
  if (scenario.cityId !== normalizeCityKey(cityId) || !Array.isArray(scenario.recommendedActions)) return null;
  return scenario;
}

function scenarioHasSpatialLineage(scenario: ScenarioRecord | null | undefined): boolean {
  return Boolean(
    scenario?.recommendedActions?.some((action) => (
      action.evidenceMode === "spectral_action_readiness"
      && typeof action.targetId === "string"
      && Array.isArray(action.targetBounds)
      && action.targetBounds.length === 4
      && typeof action.allocatedBudgetUsd === "number"
      && action.allocatedBudgetUsd > 0
    )),
  );
}

async function preferSpatialScenario(
  scenario: ScenarioRecord,
  cityId: string,
  budgetUsd: number,
  planningMode: PlanningMode,
  signal?: AbortSignal,
): Promise<ScenarioRecord> {
  // A successful API response is not necessarily spatial. Older/serverless
  // runtimes can return a generic benchmark with HTTP 200 when the compact
  // catalog is present only in the browser bundle. For the canonical atlas
  // preview, the spatial catalog is authoritative whenever it matches the
  // requested city/budget/mode; this keeps scenario maps and atlas markers
  // on one source instead of silently mixing 11 spatial actions with 3 legacy
  // benchmark actions.
  if (scenarioHasSpatialLineage(scenario)) return scenario;
  if (budgetUsd !== 120_000 || planningMode !== "benchmark_share") return scenario;
  return await fetchStaticSpatialScenario(cityId, signal) ?? scenario;
}

export async function listScenarios(cityId?: string, signal?: AbortSignal): Promise<ScenarioRecord[]> {
  const query = cityId ? `?city_id=${encodeURIComponent(normalizeCityKey(cityId))}` : "";
  try {
    const payload = await fetchJson<ScenarioRecord[] | { scenarios?: unknown }>(`/v1/scenarios${query}`, { signal });
    // Accept both the current list response and the short-lived object
    // envelope used by older local API processes. Never let a response-shape
    // difference throw from the city route during render.
    const records = arrayValue<ScenarioRecord>(Array.isArray(payload) ? payload : payload?.scenarios);
    if (records.length && cityId && !records.some(scenarioHasSpatialLineage)) {
      const spatialFallback = await fetchStaticSpatialScenario(cityId, signal).catch(() => null);
      if (spatialFallback) return [spatialFallback];
    }
    if (records.length || !cityId) return records;
    const fallback = await fetchStaticSpatialScenario(cityId, signal);
    return fallback ? [fallback] : records;
  } catch (error) {
    if (signal?.aborted) throw error;
    const fallback = cityId ? await fetchStaticSpatialScenario(cityId, signal).catch(() => null) : null;
    if (fallback) return [fallback];
    throw error;
  }
}

export async function getScenarioAuditStatuses(signal?: AbortSignal): Promise<ScenarioAuditStatus[]> {
  const payload = await fetchJson<ScenarioAuditStatus[]>("/v1/scenarios/audit-status", { signal });
  return payload.map((item) => ({ ...item, errors: arrayValue(item.errors) }));
}

type WhatIfGenerationOptions = { label?: string; presetKey?: string | null; planningMode?: PlanningMode; selectedTargetId?: string | null };

/** Stateless comparison source; safe across serverless cold starts and deployments. */
export async function previewWhatIfScenario(
  cityId: string,
  budgetUsd: number,
  planningMode: PlanningMode,
  options?: Pick<WhatIfGenerationOptions, "label" | "presetKey" | "selectedTargetId">,
  signal?: AbortSignal,
): Promise<ScenarioRecord> {
  try {
    const scenario = await fetchPublicComputation<ScenarioRecord>(
      "/v1/scenarios/preview",
      {
        city_id: normalizeCityKey(cityId),
        budget_usd: budgetUsd,
        planning_mode: planningMode,
        label: options?.label?.trim(),
        preset_key: options?.presetKey?.trim(),
        selected_target_id: options?.selectedTargetId?.trim(),
      },
      SCENARIO_PREVIEW_TIMEOUT_MS,
      signal,
    );
    return preferSpatialScenario(scenario, cityId, budgetUsd, planningMode, signal);
  } catch (error) {
    if (signal?.aborted || budgetUsd !== 120000 || planningMode !== "benchmark_share" || options?.selectedTargetId) throw error;
    const fallback = await fetchStaticSpatialScenario(cityId, signal).catch(() => null);
    if (fallback) return { ...fallback, label: options?.label?.trim() || fallback.label };
    throw error;
  }
}

export async function listCostSources(): Promise<CostSource[]> {
  return fetchJson<CostSource[]>("/v1/cost-sources");
}

export async function listInterventions(): Promise<InterventionRecord[]> {
  return fetchJson<InterventionRecord[]>("/v1/interventions");
}

export async function createWhatIfScenarios(
  cityId: string,
  budgetUsd: number,
  options?: WhatIfGenerationOptions,
): Promise<ScenarioRecord> {
  // Public what-if generation is deterministic computation, not a durable
  // mutation. Use the read-only contract so it works identically on local,
  // serverless, and horizontally scaled runtimes without auth or scratch DB
  // persistence. Authenticated POST remains available for future durable
  // scenario storage clients.
  return previewWhatIfScenario(
    cityId,
    budgetUsd,
    options?.planningMode ?? "best_under_budget",
    options,
  );
}

export async function resetAndGenerateScenarios(
  cityId: string,
  budgetUsd: number,
  options?: { label?: string; presetKey?: string | null; planningMode?: PlanningMode; selectedTargetId?: string | null },
): Promise<{ clearedCount: number; scenario: ScenarioRecord }> {
  return fetchJson<{ clearedCount: number; scenario: ScenarioRecord }>("/v1/scenarios/reset", {
    method: "POST",
    body: JSON.stringify({
      cityId: normalizeCityKey(cityId),
      budgetUsd,
      label: options?.label,
      presetKey: options?.presetKey ?? null,
      selectedTargetId: options?.selectedTargetId ?? null,
      planningMode: options?.planningMode ?? "best_under_budget",
    }),
  });
}

export async function listRuns(cityId?: string, signal?: AbortSignal): Promise<RunRecord[]> {
  const query = cityId ? `?city_id=${encodeURIComponent(normalizeCityKey(cityId))}` : "";
  const response = await fetchJson<{ runs: any[] }>(`/v1/runs${query}`, { signal });
  
  // Normalize response to ensure required fields are present and correctly named
  const runs = response.runs ?? [];
  return runs.map(run => ({
    id: run.id ?? "",
    cityId: run.cityId ?? run.city_id ?? "",
    scenario: run.scenario ?? "",
    queueJobId: run.queueJobId ?? run.queue_job_id ?? null,
    status: run.status ?? "queued",
    progress: typeof run.progress === "number" ? run.progress : 0,
    // CRITICAL: Ensure updatedAt is always a string, never undefined
    updatedAt: String(run.updatedAt ?? run.updated_at ?? run.createdAt ?? run.created_at ?? new Date().toISOString()),
    outputs: Array.isArray(run.outputs) ? run.outputs : [],
    summary: run.summary ?? "",
    outputArtifactIds: Array.isArray(run.outputArtifactIds ?? run.output_artifact_ids) ? (run.outputArtifactIds ?? run.output_artifact_ids) : [],
    logs: Array.isArray(run.logs) ? run.logs : [],
  })) as RunRecord[];
}

export async function getRun(runId: string): Promise<RunDetail> {
  return fetchJson<RunDetail>(`/v1/runs/${encodeURIComponent(runId)}`);
}

export async function listArtifacts(): Promise<ArtifactRecord[]> {
  return fetchJson<ArtifactRecord[]>("/v1/artifacts");
}

export async function getRobustnessLab(): Promise<RobustnessLab> {
  return fetchJson<RobustnessLab>("/v1/robustness/lab");
}

export async function runRobustnessExperiment(experiment: RobustnessLabExperiment): Promise<RobustnessLab> {
  return fetchPublicComputation<RobustnessLab>("/v1/robustness/lab/preview", {
    edgeRetention: experiment.edgeRetention,
    trials: experiment.trials,
    redundantLinks: experiment.redundantLinks,
  });
}

export async function queueRun(cityId: string, scenario: string): Promise<RunRecord> {
  return fetchJson<RunRecord>("/v1/runs", {
    method: "POST",
    body: JSON.stringify({ cityId: normalizeCityKey(cityId), scenario }),
  });
}

export function artifactDownloadUrl(artifactId: string): string {
  return `${API_BASE_URL}/v1/artifacts/${encodeURIComponent(artifactId)}`;
}
