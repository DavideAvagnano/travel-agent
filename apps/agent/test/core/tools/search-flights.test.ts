// Pure filter logic against the fixed seed data — no network, no LLM.

import { test, expect } from "bun:test";
import { searchFlights } from "../../../src/core/tools/search-flights.ts";
import { FLIGHTS } from "../../../src/core/tools/data.ts";
import { DEFAULT_CONTEXT } from "../../../src/core/context.ts";

test("finds every seeded flight to a destination", async () => {
  const expected = FLIGHTS.filter((f) => f.destination === "Rome");
  const { flights } = await searchFlights.run(
    { destination: "Rome" },
    DEFAULT_CONTEXT,
  );
  expect(flights).toEqual(expected);
  expect((flights as unknown[]).length).toBeGreaterThan(0);
});

test("filters by origin and max price together", async () => {
  const expected = FLIGHTS.filter(
    (f) => f.destination === "Rome" && f.origin === "London" && f.price <= 100,
  );
  const { flights } = await searchFlights.run(
    { destination: "Rome", origin: "London", maxPrice: 100 },
    DEFAULT_CONTEXT,
  );
  expect(flights).toEqual(expected);
});

test("is case-insensitive on destination", async () => {
  const { flights } = await searchFlights.run(
    { destination: "rOmE" },
    DEFAULT_CONTEXT,
  );
  expect((flights as unknown[]).length).toBe(
    FLIGHTS.filter((f) => f.destination === "Rome").length,
  );
});

test("returns no flights for an unseeded destination", async () => {
  const { flights } = await searchFlights.run(
    { destination: "Atlantis" },
    DEFAULT_CONTEXT,
  );
  expect(flights).toEqual([]);
});
