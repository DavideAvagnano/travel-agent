import { z } from "zod";
import { saveItinerary, type NewItineraryItem } from "@travel-agent/core";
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
// earlier search results, and persists it — a real mutation through the
// repository layer (packages/core → packages/db), as D8 requires of any
// write tool.
export const buildItinerary: Tool<z.infer<typeof args>> = {
  name: "build_itinerary",
  description:
    "Assemble an itinerary from previously found flight and hotel ids, " +
    "computing the total price, and save it. Call search_flights/" +
    "search_hotels first to get valid ids.",
  args,
  kind: "write",
  risk: "safe",
  async run(input, ctx) {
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

    const items: NewItineraryItem[] = [
      ...flights.map((f) => ({
        type: "flight" as const,
        refId: f.id,
        label: `${f.airline}: ${f.origin} → ${f.destination}`,
        price: f.price,
      })),
      ...hotels.map((h) => ({
        type: "hotel" as const,
        refId: h.id,
        label: `${h.name} (${input.nights} nights)`,
        price: h.pricePerNight * input.nights,
      })),
    ];

    const itineraryId = await saveItinerary(ctx.tenantId, ctx.conversationId, {
      destination: input.destination,
      nights: input.nights,
      total: flightTotal + hotelTotal,
      notes: input.notes,
      items,
    });

    return {
      itineraryId,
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
