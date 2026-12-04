import type { CityExperience, CityProfile } from "./types";

/**
 * Resolves the user-facing package state from two API surfaces.
 *
 * The city catalog is authoritative for whether a package is registered. The
 * experience endpoint is enrichment: it adds summaries and package details but
 * must not be able to downgrade a registered city when it is stale or offline.
 */
export function isCatalogBundled(city?: CityProfile | null): boolean {
  return city?.bundled === true || city?.status === "Ready";
}

export function isCityBundled(city?: CityProfile | null, experience?: CityExperience | null): boolean {
  // Explicit catalog state is authoritative. Only fall back to experience
  // metadata for legacy responses that omit the optional `bundled` field and
  // do not expose a non-ready catalog status.
  if (city?.bundled !== undefined || (city && city.status !== "Research")) {
    return isCatalogBundled(city);
  }
  return isCatalogBundled(city) || experience?.bundled === true;
}

export function buildBundledCityIds(cities: CityProfile[], experiences: CityExperience[]): Set<string> {
  const experienceByCityId = new Map(experiences.map((experience) => [experience.cityId, experience]));
  const catalogIds = new Set(cities.map((city) => city.id));
  return new Set([
    ...cities.filter((city) => isCityBundled(city, experienceByCityId.get(city.id))).map((city) => city.id),
    ...experiences.filter((experience) => experience.bundled && !catalogIds.has(experience.cityId)).map((experience) => experience.cityId),
  ]);
}

export function getFirstBundledExperience(cities: CityProfile[], experiences: CityExperience[]): CityExperience | undefined {
  // Only an explicitly bundled experience is safe to use as an enriched
  // featured card. Catalog readiness still protects status labels elsewhere,
  // but a stale false experience should not be presented as enriched content.
  return experiences.find((experience) => experience.bundled && isCityBundled(cities.find((city) => city.id === experience.cityId), experience));
}

