import { describe, expect, it } from "vitest";

import { CITY_CATALOG, normalizeCatalogCityKey } from "./city-catalog";
import { normalizeCityKey } from "./study-city";

describe("canonical city catalog", () => {
  it("exposes every catalog city to the offline client", () => {
    expect(CITY_CATALOG.map((city) => city.id)).toEqual([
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
    expect(CITY_CATALOG.find((city) => city.id === "bengaluru")).toMatchObject({
      status: "Ready",
      bundled: true,
      baselineTempC: 39.5,
    });
  });

  it("uses the same canonical key rules for aliases and missing values", () => {
    expect(normalizeCatalogCityKey("NYC")).toBe("new-york-city");
    expect(normalizeCityKey("Los Angeles")).toBe("los-angeles");
    expect(normalizeCityKey("Bangalore")).toBe("bengaluru");
    expect(normalizeCityKey()).toBe("custom");
    expect(normalizeCityKey("   ")).toBe("custom");
  });
});
