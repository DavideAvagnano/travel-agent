import type { AnyTool } from "./types.ts";
import { searchFlights } from "./search-flights.ts";
import { searchHotels } from "./search-hotels.ts";
import { buildItinerary } from "./build-itinerary.ts";

export const TOOLS: Record<string, AnyTool> = {
  [searchFlights.name]: searchFlights,
  [searchHotels.name]: searchHotels,
  [buildItinerary.name]: buildItinerary,
};

export type { Tool, AnyTool, ToolResult } from "./types.ts";
