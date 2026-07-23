// Typed queries over `conversations`/`messages` — always scoped by tenant
// (P-4): access control lives in the query, never in a prompt.

import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { MessagePartSchema, type MessagePart } from "@travel-agent/shared";
import { db } from "./client.ts";
import { conversations, messages, type MessageRole } from "./schema.ts";

export type StoredMessage = {
  id: string;
  role: MessageRole;
  parts: MessagePart[];
  createdAt: Date;
};

// Parts are stored as jsonb; validate them on the way back out (P-7) — a row
// written by an older shape or a bad actor must not reach the app as `unknown`.
const PartsSchema = z.array(MessagePartSchema);

export async function insertConversation(tenantId: string): Promise<string> {
  const [row] = await db
    .insert(conversations)
    .values({ tenantId })
    .returning({ id: conversations.id });
  if (!row) throw new Error("insertConversation: no row returned");
  return row.id;
}

export async function findConversation(
  tenantId: string,
  id: string,
): Promise<{ id: string } | undefined> {
  const [row] = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.tenantId, tenantId)));
  return row;
}

/** Append messages to a conversation in one transaction — all of them land, or
 * none do. Plural on purpose: a chat turn is a user message *and* the
 * assistant's reply, and a half-written turn (a question with no answer, or an
 * answer with no question) is not a state the history should ever hold. */
export async function insertMessages(input: {
  tenantId: string;
  conversationId: string;
  messages: Array<{ role: MessageRole; parts: MessagePart[] }>;
}): Promise<void> {
  if (input.messages.length === 0) return;
  await db.transaction(async (tx) => {
    // One statement per row rather than a single multi-row INSERT: `seq` is
    // what `listMessages` orders by, and Postgres does not promise that a
    // multi-row VALUES list consumes the identity sequence in list order.
    // Two rows per turn — the cost of being certain is nothing.
    for (const m of input.messages) {
      await tx.insert(messages).values({
        tenantId: input.tenantId,
        conversationId: input.conversationId,
        role: m.role,
        parts: m.parts,
      });
    }
    // Scope the touch by tenant too (P-4): every write is tenant-bounded, even
    // when the conversation id alone would already be unique.
    await tx
      .update(conversations)
      .set({ updatedAt: new Date() })
      .where(
        and(
          eq(conversations.id, input.conversationId),
          eq(conversations.tenantId, input.tenantId),
        ),
      );
  });
}

export async function listMessages(
  tenantId: string,
  conversationId: string,
): Promise<StoredMessage[]> {
  const rows = await db
    .select({
      id: messages.id,
      role: messages.role,
      parts: messages.parts,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conversationId),
        eq(messages.tenantId, tenantId),
      ),
    )
    .orderBy(asc(messages.seq));

  return rows.map((r) => ({ ...r, parts: PartsSchema.parse(r.parts) }));
}
