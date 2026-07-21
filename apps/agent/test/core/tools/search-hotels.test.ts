import { test, expect } from "bun:test";
import { searchHotels } from "../../../src/core/tools/search-hotels.ts";
import { HOTELS } from "../../../src/core/tools/data.ts";
import { DEFAULT_CONTEXT } from "../../../src/core/context.ts";

test("finds every seeded hotel in a city", async () => {
  const expected = HOTELS.filter((h) => h.city === "Rome");
  const { hotels } = await searchHotels.run({ city: "Rome" }, DEFAULT_CONTEXT);
  expect(hotels).toEqual(expected);
  expect((hotels as unknown[]).length).toBeGreaterThan(1);
});

test("filters by max price per night and min rating together", async () => {
  const expected = HOTELS.filter(
    (h) => h.city === "Rome" && h.pricePerNight <= 100 && h.rating >= 4,
  );
  const { hotels } = await searchHotels.run(
    { city: "Rome", maxPricePerNight: 100, minRating: 4 },
    DEFAULT_CONTEXT,
  );
  expect(hotels).toEqual(expected);
});

test("returns no hotels for an unseeded city", async () => {
  const { hotels } = await searchHotels.run(
    { city: "Atlantis" },
    DEFAULT_CONTEXT,
  );
  expect(hotels).toEqual([]);
});
