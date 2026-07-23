-- Money becomes explicit: every amount is an integer number of euro cents, and
-- the column names say so (packages/shared/src/money.ts).
--
-- Renamed rather than dropped and recreated: an ADD COLUMN ... NOT NULL with no
-- default cannot be applied to a table that already has rows, and dropping
-- would throw away existing itineraries. Since the columns keep their rows, the
-- values are rescaled here too — what was stored as whole euros is the same
-- amount in cents.
ALTER TABLE "itineraries" RENAME COLUMN "total" TO "total_cents";--> statement-breakpoint
ALTER TABLE "itinerary_items" RENAME COLUMN "price" TO "price_cents";--> statement-breakpoint
UPDATE "itineraries" SET "total_cents" = "total_cents" * 100;--> statement-breakpoint
UPDATE "itinerary_items" SET "price_cents" = "price_cents" * 100;
