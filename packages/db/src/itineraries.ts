import { and, eq } from "drizzle-orm";
import { db } from "./client.ts";
import {
  itineraries,
  itineraryItems,
  type ItineraryItemType,
} from "./schema.ts";

export type NewItineraryItem = {
  type: ItineraryItemType;
  refId: string;
  label: string;
  priceCents: number;
};

export type StoredItinerary = {
  id: string;
  destination: string;
  nights: number;
  totalCents: number;
  notes: string | null;
  items: Array<NewItineraryItem & { id: string }>;
};

export async function insertItinerary(input: {
  tenantId: string;
  conversationId?: string;
  destination: string;
  nights: number;
  totalCents: number;
  notes?: string;
  items: NewItineraryItem[];
}): Promise<string> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(itineraries)
      .values({
        tenantId: input.tenantId,
        conversationId: input.conversationId,
        destination: input.destination,
        nights: input.nights,
        totalCents: input.totalCents,
        notes: input.notes,
      })
      .returning({ id: itineraries.id });
    if (!row) throw new Error("insertItinerary: no row returned");

    if (input.items.length > 0) {
      await tx.insert(itineraryItems).values(
        input.items.map((item) => ({
          tenantId: input.tenantId,
          itineraryId: row.id,
          type: item.type,
          refId: item.refId,
          label: item.label,
          priceCents: item.priceCents,
        })),
      );
    }

    return row.id;
  });
}

export async function findItinerary(
  tenantId: string,
  id: string,
): Promise<StoredItinerary | undefined> {
  const [itinerary] = await db
    .select()
    .from(itineraries)
    .where(and(eq(itineraries.id, id), eq(itineraries.tenantId, tenantId)));
  if (!itinerary) return undefined;

  const items = await db
    .select({
      id: itineraryItems.id,
      type: itineraryItems.type,
      refId: itineraryItems.refId,
      label: itineraryItems.label,
      priceCents: itineraryItems.priceCents,
    })
    .from(itineraryItems)
    .where(
      and(
        eq(itineraryItems.itineraryId, id),
        eq(itineraryItems.tenantId, tenantId),
      ),
    );

  return {
    id: itinerary.id,
    destination: itinerary.destination,
    nights: itinerary.nights,
    totalCents: itinerary.totalCents,
    notes: itinerary.notes,
    items,
  };
}
