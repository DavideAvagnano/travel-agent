// Drizzle schema — the single source of truth for the domain tables. ADR D9.
// Every table carries `tenant_id` from its first migration (P-6); one
// hardcoded tenant until auth (P3) populates it from a real session.
//
// Monetary columns are integer euro cents and say so in their name — one unit
// for the whole system (packages/shared/src/money.ts).
//
// `bookings` has no reader/writer yet — `book`/`cancel` land at P3 — but the
// ADR's P2 phase text names it explicitly alongside the other tables, so the
// schema (not the write path) arrives now.

import {
  pgTable,
  uuid,
  text,
  integer,
  timestamp,
  jsonb,
  bigint,
  index,
} from "drizzle-orm/pg-core";
import type { MessagePart } from "@travel-agent/shared";

export const conversations = pgTable("conversations", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: text("tenant_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type MessageRole = "user" | "assistant";

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id),
    role: text("role").notNull().$type<MessageRole>(),
    parts: jsonb("parts").notNull().$type<MessagePart[]>(),
    seq: bigint("seq", { mode: "number" }).generatedAlwaysAsIdentity(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("messages_tenant_conversation_seq_idx").on(
      t.tenantId,
      t.conversationId,
      t.seq,
    ),
  ],
);

export const itineraries = pgTable("itineraries", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: text("tenant_id").notNull(),
  conversationId: uuid("conversation_id").references(() => conversations.id),
  destination: text("destination").notNull(),
  nights: integer("nights").notNull(),
  totalCents: integer("total_cents").notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type ItineraryItemType = "flight" | "hotel";

export const itineraryItems = pgTable("itinerary_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: text("tenant_id").notNull(),
  itineraryId: uuid("itinerary_id")
    .notNull()
    .references(() => itineraries.id),
  type: text("type").notNull().$type<ItineraryItemType>(),
  refId: text("ref_id").notNull(), // the mock search result id (e.g. "fl_2")
  label: text("label").notNull(),
  priceCents: integer("price_cents").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// No use-case reads or writes this yet (D8's `book`/`cancel` are P3) — see
// the file header.
export const bookings = pgTable("bookings", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: text("tenant_id").notNull(),
  itineraryItemId: uuid("itinerary_item_id")
    .notNull()
    .references(() => itineraryItems.id),
  status: text("status").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
