// Ground truth is computed from the seed data independently of the tool
// (P-7) — an assertion a buggy total could also satisfy is not a test. This
// tool persists (D7/D8), so these tests hit the real Postgres from
// `docker compose up -d` and verify the row it wrote via getItinerary.

import { test, expect } from "bun:test";
import { randomUUID } from "node:crypto";
import { formatEur } from "@travel-agent/shared";
import { getItinerary } from "@travel-agent/core";
import { buildItinerary } from "../../../src/core/tools/build-itinerary.ts";
import { FLIGHTS, HOTELS } from "../../../src/core/tools/data.ts";
import type { AgentContext } from "../../../src/core/context.ts";

// A tool.run write test hits the real DB (Postgres from `docker compose up
// -d`) — a dedicated tenant per file keeps it from piling test rows into the
// "default" tenant that real (manual/dev) traffic also uses.
const TEST_CONTEXT: AgentContext = {
  tenantId: `test-tenant-${randomUUID()}`,
  permissions: ["*"],
};

test("computes the total from the chosen flight and hotel across the stay, and persists it", async () => {
  const flight = FLIGHTS[1]!; // fl_2, London -> Rome, €78.00
  const hotel = HOTELS[1]!; // ht_2, Colosseo Inn, €60.00/night
  const nights = 3;
  const expectedTotalCents =
    flight.priceCents + hotel.pricePerNightCents * nights;

  const result = await buildItinerary.run(
    {
      destination: "Rome",
      nights,
      flightIds: [flight.id],
      hotelIds: [hotel.id],
    },
    TEST_CONTEXT,
  );

  expect(result.totalCents).toBe(expectedTotalCents);
  // The formatted total the model will quote must be the same amount.
  expect(result.total).toBe(formatEur(expectedTotalCents));
  expect(result.flights).toEqual([flight]);
  expect(result.hotels).toEqual([hotel]);

  const stored = await getItinerary(
    TEST_CONTEXT.tenantId,
    result.itineraryId as string,
  );
  expect(stored?.totalCents).toBe(expectedTotalCents);
  expect(stored?.destination).toBe("Rome");
  // The stored line items add up to the stored total, to the cent.
  expect(
    stored?.items.map((i) => i.priceCents).reduce((a, b) => a + b, 0),
  ).toBe(expectedTotalCents);
});

test("sums multiple flights and hotels", async () => {
  const flights = [FLIGHTS[0]!, FLIGHTS[1]!];
  const hotels = [HOTELS[0]!, HOTELS[2]!];
  const nights = 2;
  const expectedTotalCents =
    flights.reduce((sum, f) => sum + f.priceCents, 0) +
    hotels.reduce((sum, h) => sum + h.pricePerNightCents * nights, 0);

  const result = await buildItinerary.run(
    {
      destination: "Rome",
      nights,
      flightIds: flights.map((f) => f.id),
      hotelIds: hotels.map((h) => h.id),
    },
    TEST_CONTEXT,
  );

  expect(result.totalCents).toBe(expectedTotalCents);
});

test("flags ids that do not match any seeded flight or hotel", async () => {
  const result = await buildItinerary.run(
    {
      destination: "Rome",
      nights: 1,
      flightIds: ["fl_999"],
      hotelIds: [],
    },
    TEST_CONTEXT,
  );

  expect(result.totalCents).toBe(0);
  expect(result.unknownFlightIds).toEqual(["fl_999"]);
});

test("an empty selection totals zero", async () => {
  const result = await buildItinerary.run(
    { destination: "Rome", nights: 3, flightIds: [], hotelIds: [] },
    TEST_CONTEXT,
  );
  expect(result.totalCents).toBe(0);
});
