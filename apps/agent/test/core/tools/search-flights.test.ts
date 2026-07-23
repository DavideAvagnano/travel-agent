// Pure filter logic against the fixed seed data — no network, no LLM.

import { test, expect } from "bun:test";
import { formatEur } from "@travel-agent/shared";
import { searchFlights } from "../../../src/core/tools/search-flights.ts";
import { FLIGHTS, type Flight } from "../../../src/core/tools/data.ts";
import { buildContext } from "../../../src/core/context.ts";

// What the tool is expected to return for a seeded flight: the record itself
// plus the formatted price the model quotes back (money.ts). Derived from the
// seed data, not transcribed from the tool's own output (P-7).
const expose = (f: Flight) => ({ ...f, price: formatEur(f.priceCents) });

test("finds every seeded flight to a destination", async () => {
  const expected = FLIGHTS.filter((f) => f.destination === "Rome").map(expose);
  const { flights } = await searchFlights.run(
    { destination: "Rome" },
    buildContext(),
  );
  expect(flights).toEqual(expected);
  expect((flights as unknown[]).length).toBeGreaterThan(0);
});

test("filters by origin and max price together", async () => {
  const expected = FLIGHTS.filter(
    (f) =>
      f.destination === "Rome" &&
      f.origin === "London" &&
      f.priceCents <= 10000,
  ).map(expose);
  const { flights } = await searchFlights.run(
    { destination: "Rome", origin: "London", maxPriceCents: 10000 },
    buildContext(),
  );
  expect(flights).toEqual(expected);
});

test("the exposed price is the cents amount, formatted", async () => {
  // The one place the two representations of an amount must agree: a wrong
  // conversion here is money shown wrong to the user (money.ts).
  const cheapest = [...FLIGHTS].sort((a, b) => a.priceCents - b.priceCents)[0]!;
  const { flights } = await searchFlights.run(
    { destination: cheapest.destination, origin: cheapest.origin },
    buildContext(),
  );
  const found = (flights as Array<{ id: string; price: string }>).find(
    (f) => f.id === cheapest.id,
  );
  expect(found?.price).toBe(formatEur(cheapest.priceCents));
  expect(found?.price).toContain("€");
});

test("is case-insensitive on destination", async () => {
  const { flights } = await searchFlights.run(
    { destination: "rOmE" },
    buildContext(),
  );
  expect((flights as unknown[]).length).toBe(
    FLIGHTS.filter((f) => f.destination === "Rome").length,
  );
});

test("returns no flights for an unseeded destination", async () => {
  const { flights } = await searchFlights.run(
    { destination: "Atlantis" },
    buildContext(),
  );
  expect(flights).toEqual([]);
});
