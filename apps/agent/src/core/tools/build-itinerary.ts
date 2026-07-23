import { z } from "zod";
import { formatEur } from "@travel-agent/shared";
import { saveItinerary, type NewItineraryItem } from "@travel-agent/core";
import { defineTool } from "./types.ts";
import { FLIGHTS, HOTELS, lookup } from "./data.ts";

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
export const buildItinerary = defineTool({
  name: "build_itinerary",
  description:
    "Assemble an itinerary from previously found flight and hotel ids, " +
    "computing the total price, and save it. Call search_flights/" +
    "search_hotels first to get valid ids.",
  args,
  kind: "write",
  risk: "safe",
  run: async (input, ctx) => {
    const { found: flights, unknown: unknownFlightIds } = lookup(
      FLIGHTS,
      input.flightIds,
    );
    const { found: hotels, unknown: unknownHotelIds } = lookup(
      HOTELS,
      input.hotelIds,
    );

    // Integer cents throughout, so the total is exactly the sum of its parts
    // (money.ts) — a plan whose line items don't add up to its own total is
    // the one arithmetic error this tool must never make.
    const flightTotalCents = flights.reduce((sum, f) => sum + f.priceCents, 0);
    const hotelTotalCents = hotels.reduce(
      (sum, h) => sum + h.pricePerNightCents * input.nights,
      0,
    );
    const totalCents = flightTotalCents + hotelTotalCents;

    const items: NewItineraryItem[] = [
      ...flights.map((f) => ({
        type: "flight" as const,
        refId: f.id,
        label: `${f.airline}: ${f.origin} → ${f.destination}`,
        priceCents: f.priceCents,
      })),
      ...hotels.map((h) => ({
        type: "hotel" as const,
        refId: h.id,
        label: `${h.name} (${input.nights} nights)`,
        priceCents: h.pricePerNightCents * input.nights,
      })),
    ];

    const itineraryId = await saveItinerary(ctx.tenantId, ctx.conversationId, {
      destination: input.destination,
      nights: input.nights,
      totalCents,
      notes: input.notes,
      items,
    });

    return {
      itineraryId,
      destination: input.destination,
      nights: input.nights,
      flights,
      hotels,
      totalCents,
      total: formatEur(totalCents),
      notes: input.notes,
      ...(unknownFlightIds.length > 0 || unknownHotelIds.length > 0
        ? { unknownFlightIds, unknownHotelIds }
        : {}),
    };
  },
});
