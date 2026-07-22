-- Move messages from a flat `content` string to structured `parts` (jsonb).
-- Data-preserving: every existing row's text becomes a single text part, so no
-- history is lost. (drizzle-kit's generated ADD ... NOT NULL was rewritten to
-- add nullable, backfill, then enforce NOT NULL — the snapshot end-state is
-- unchanged.)
ALTER TABLE "messages" ADD COLUMN "parts" jsonb;--> statement-breakpoint
UPDATE "messages" SET "parts" = jsonb_build_array(jsonb_build_object('type', 'text', 'text', "content"));--> statement-breakpoint
ALTER TABLE "messages" ALTER COLUMN "parts" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "seq" bigint NOT NULL GENERATED ALWAYS AS IDENTITY (sequence name "messages_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1);--> statement-breakpoint
CREATE INDEX "messages_tenant_conversation_seq_idx" ON "messages" USING btree ("tenant_id","conversation_id","seq");--> statement-breakpoint
ALTER TABLE "messages" DROP COLUMN "content";