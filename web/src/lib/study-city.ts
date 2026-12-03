export const defaultStudyCityId = "boston";
export const defaultStudyCityLabel = "Study city";

const CITY_ALIASES: Record<string, string> = {
  boston: "boston",
  "boston-ma": "boston",
  "boston-study": "boston",
  "city-of-boston": "boston",
  "boston-research": "boston",
  nyc: "new-york-city",
  "new-york": "new-york-city",
  "new-york-city": "new-york-city",
  chicago: "chicago",
  la: "los-angeles",
  "los-angeles": "los-angeles",
  houston: "houston",
  custom: "custom",
};

export function normalizeCityKey(value?: string | null): string {
  if (!value) {
    return defaultStudyCityId;
  }
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/_/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  if (!normalized) {
    return defaultStudyCityId;
  }
  return CITY_ALIASES[normalized] ?? normalized;
}