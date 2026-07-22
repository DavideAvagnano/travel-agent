import { z } from "zod";
import { defineTool } from "./types.ts";
import { FLIGHTS } from "./data.ts";

const args = z.object({
  destination: z.string().min(1),
  origin: z.string().min(1).optional(),
  maxPrice: z.number().positive().optional(),
});

export const searchFlights = defineTool({
  name: "search_flights",
  description:
    "Search mock flights to a destination. Optionally filter by origin city " +
    "and a maximum price per ticket.",
  args,
  kind: "read",
  risk: "safe",
  run: async (input) => {
    const flights = FLIGHTS.filter(
      (f) =>
        f.destination.toLowerCase() === input.destination.toLowerCase() &&
        (!input.origin ||
          f.origin.toLowerCase() === input.origin.toLowerCase()) &&
        (input.maxPrice === undefined || f.price <= input.maxPrice),
    );
    return { flights };
  },
});
