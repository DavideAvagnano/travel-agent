// Ground truth is computed from the seed data independently of the tool
// (P-7) — an assertion a buggy total could also satisfy is not a test.

import { test, expect } from "bun:test";
import { buildItinerary } from "../../../src/core/tools/build-itinerary.ts";
import { FLIGHTS, HOTELS } from "../../../src/core/tools/data.ts";
import { DEFAULT_CONTEXT } from "../../../src/core/context.ts";

test("computes the total from the chosen flight and hotel across the stay", async () => {
  const flight = FLIGHTS[1]!; // fl_2, London -> Rome, 78
  const hotel = HOTELS[1]!; // ht_2, Colosseo Inn, 60/night
  const nights = 3;
  const expectedTotal = flight.price + hotel.pricePerNight * nights;

  const result = await buildItinerary.run(
    {
      destination: "Rome",
      nights,
      flightIds: [flight.id],
      hotelIds: [hotel.id],
    },
    DEFAULT_CONTEXT,
  );

  expect(result.total).toBe(expectedTotal);
  expect(result.flights).toEqual([flight]);
  expect(result.hotels).toEqual([hotel]);
});

test("sums multiple flights and hotels", async () => {
  const flights = [FLIGHTS[0]!, FLIGHTS[1]!];
  const hotels = [HOTELS[0]!, HOTELS[2]!];
  const nights = 2;
  const expectedTotal =
    flights.reduce((sum, f) => sum + f.price, 0) +
    hotels.reduce((sum, h) => sum + h.pricePerNight * nights, 0);

  const result = await buildItinerary.run(
    {
      destination: "Rome",
      nights,
      flightIds: flights.map((f) => f.id),
      hotelIds: hotels.map((h) => h.id),
    },
    DEFAULT_CONTEXT,
  );

  expect(result.total).toBe(expectedTotal);
});

test("flags ids that do not match any seeded flight or hotel", async () => {
  const result = await buildItinerary.run(
    {
      destination: "Rome",
      nights: 1,
      flightIds: ["fl_999"],
      hotelIds: [],
    },
    DEFAULT_CONTEXT,
  );

  expect(result.total).toBe(0);
  expect(result.unknownFlightIds).toEqual(["fl_999"]);
});

test("an empty selection totals zero", async () => {
  const result = await buildItinerary.run(
    { destination: "Rome", nights: 3, flightIds: [], hotelIds: [] },
    DEFAULT_CONTEXT,
  );
  expect(result.total).toBe(0);
});
