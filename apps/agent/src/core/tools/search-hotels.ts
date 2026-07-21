import { z } from "zod";
import type { Tool } from "./types.ts";
import { HOTELS } from "./data.ts";

const args = z.object({
  city: z.string().min(1),
  maxPricePerNight: z.number().positive().optional(),
  minRating: z.number().min(0).max(5).optional(),
});

export const searchHotels: Tool<z.infer<typeof args>> = {
  name: "search_hotels",
  description:
    "Search mock hotels in a city. Optionally filter by maximum price per " +
    "night and minimum rating.",
  args,
  kind: "read",
  risk: "safe",
  async run(input) {
    const hotels = HOTELS.filter(
      (h) =>
        h.city.toLowerCase() === input.city.toLowerCase() &&
        (input.maxPricePerNight === undefined ||
          h.pricePerNight <= input.maxPricePerNight) &&
        (input.minRating === undefined || h.rating >= input.minRating),
    );
    return { hotels };
  },
};
