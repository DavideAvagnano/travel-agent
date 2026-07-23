import { z } from "zod";
import { formatEur } from "@travel-agent/shared";
import { defineTool } from "./types.ts";
import { FLIGHTS } from "./data.ts";

const args = z.object({
  destination: z.string().min(1),
  origin: z.string().min(1).optional(),
  maxPriceCents: z.number().int().positive().optional(),
});

export const searchFlights = defineTool({
  name: "search_flights",
  description:
    "Search mock flights to a destination. Optionally filter by origin city " +
    "and a maximum price per ticket, in euro cents (a €600 budget is 60000).",
  args,
  kind: "read",
  risk: "safe",
  run: async (input) => {
    const flights = FLIGHTS.filter(
      (f) =>
        f.destination.toLowerCase() === input.destination.toLowerCase() &&
        (!input.origin ||
          f.origin.toLowerCase() === input.origin.toLowerCase()) &&
        (input.maxPriceCents === undefined ||
          f.priceCents <= input.maxPriceCents),
    );
    // `price` is the same amount pre-formatted: the model quotes it back
    // instead of dividing cents by 100 in its head (money.ts).
    return {
      flights: flights.map((f) => ({ ...f, price: formatEur(f.priceCents) })),
    };
  },
});
