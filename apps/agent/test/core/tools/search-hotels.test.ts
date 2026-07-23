import { test, expect } from "bun:test";
import { formatEur } from "@travel-agent/shared";
import { searchHotels } from "../../../src/core/tools/search-hotels.ts";
import { HOTELS, type Hotel } from "../../../src/core/tools/data.ts";
import { buildContext } from "../../../src/core/context.ts";

// The record plus the formatted nightly price the model quotes back (money.ts),
// derived from the seed data rather than from the tool's own output (P-7).
const expose = (h: Hotel) => ({
  ...h,
  pricePerNight: formatEur(h.pricePerNightCents),
});

test("finds every seeded hotel in a city", async () => {
  const expected = HOTELS.filter((h) => h.city === "Rome").map(expose);
  const { hotels } = await searchHotels.run({ city: "Rome" }, buildContext());
  expect(hotels).toEqual(expected);
  expect((hotels as unknown[]).length).toBeGreaterThan(1);
});

test("filters by max price per night and min rating together", async () => {
  const expected = HOTELS.filter(
    (h) => h.city === "Rome" && h.pricePerNightCents <= 10000 && h.rating >= 4,
  ).map(expose);
  const { hotels } = await searchHotels.run(
    { city: "Rome", maxPricePerNightCents: 10000, minRating: 4 },
    buildContext(),
  );
  expect(hotels).toEqual(expected);
});

test("returns no hotels for an unseeded city", async () => {
  const { hotels } = await searchHotels.run(
    { city: "Atlantis" },
    buildContext(),
  );
  expect(hotels).toEqual([]);
});
