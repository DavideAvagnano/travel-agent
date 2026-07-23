// The one place `build_itinerary` (a write tool, D7) lands its result — a
// real mutation through a repository layer, exactly as D8 requires of any
// write tool, even a "safe" one.

import {
  insertItinerary,
  findItinerary,
  type NewItineraryItem,
} from "@travel-agent/db";

export type { NewItineraryItem } from "@travel-agent/db";

export type ItineraryDraft = {
  destination: string;
  nights: number;
  totalCents: number;
  notes?: string;
  items: NewItineraryItem[];
};

export async function saveItinerary(
  tenantId: string,
  conversationId: string | undefined,
  draft: ItineraryDraft,
): Promise<string> {
  return insertItinerary({ tenantId, conversationId, ...draft });
}

export async function getItinerary(tenantId: string, id: string) {
  return findItinerary(tenantId, id);
}
