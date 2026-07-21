import { z } from "zod";
import type { Tool } from "./types.ts";
import { FLIGHTS, HOTELS } from "./data.ts";

const args = z.object({
  destination: z.string().min(1),
  nights: z.number().int().positive(),
  flightIds: z.array(z.string()).default([]),
  hotelIds: z.array(z.string()).default([]),
  notes: z.string().optional(),
});

// Safe and a write (D7): it assembles a plan from ids the model picked out of
// earlier search results. Nothing is persisted yet (no DB until P2) — the
// assembled itinerary is returned as the tool result for the model to present.
export const buildItinerary: Tool<z.infer<typeof args>> = {
  name: "build_itinerary",
  description:
    "Assemble an itinerary from previously found flight and hotel ids, " +
    "computing the total price. Call search_flights/search_hotels first to " +
    "get valid ids.",
  args,
  kind: "write",
  risk: "safe",
  async run(input) {
    const flights = FLIGHTS.filter((f) => input.flightIds.includes(f.id));
    const hotels = HOTELS.filter((h) => input.hotelIds.includes(h.id));

    const flightTotal = flights.reduce((sum, f) => sum + f.price, 0);
    const hotelTotal = hotels.reduce(
      (sum, h) => sum + h.pricePerNight * input.nights,
      0,
    );

    const unknownFlightIds = input.flightIds.filter(
      (id) => !flights.some((f) => f.id === id),
    );
    const unknownHotelIds = input.hotelIds.filter(
      (id) => !hotels.some((h) => h.id === id),
    );

    return {
      destination: input.destination,
      nights: input.nights,
      flights,
      hotels,
      total: flightTotal + hotelTotal,
      notes: input.notes,
      ...(unknownFlightIds.length > 0 || unknownHotelIds.length > 0
        ? { unknownFlightIds, unknownHotelIds }
        : {}),
    };
  },
};
