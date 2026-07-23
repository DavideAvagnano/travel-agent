import { z } from "zod";
import { formatEur } from "@travel-agent/shared";
import { defineTool } from "./types.ts";
import { HOTELS } from "./data.ts";

const args = z.object({
  city: z.string().min(1),
  maxPricePerNightCents: z.number().int().positive().optional(),
  minRating: z.number().min(0).max(5).optional(),
});

export const searchHotels = defineTool({
  name: "search_hotels",
  description:
    "Search mock hotels in a city. Optionally filter by maximum price per " +
    "night, in euro cents (€90 a night is 9000), and by minimum rating.",
  args,
  kind: "read",
  risk: "safe",
  run: async (input) => {
    const hotels = HOTELS.filter(
      (h) =>
        h.city.toLowerCase() === input.city.toLowerCase() &&
        (input.maxPricePerNightCents === undefined ||
          h.pricePerNightCents <= input.maxPricePerNightCents) &&
        (input.minRating === undefined || h.rating >= input.minRating),
    );
    // `pricePerNight` is the same amount pre-formatted: the model quotes it
    // back instead of dividing cents by 100 in its head (money.ts).
    return {
      hotels: hotels.map((h) => ({
        ...h,
        pricePerNight: formatEur(h.pricePerNightCents),
      })),
    };
  },
});
