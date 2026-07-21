// Typed queries over `conversations`/`messages` — always scoped by tenant
// (P-4): access control lives in the query, never in a prompt.

import { and, asc, eq } from "drizzle-orm";
import { db } from "./client.ts";
import { conversations, messages, type MessageRole } from "./schema.ts";

export type StoredMessage = {
  id: string;
  role: MessageRole;
  content: string;
  createdAt: Date;
};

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

export async function insertMessage(input: {
  tenantId: string;
  conversationId: string;
  role: MessageRole;
  content: string;
}): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.insert(messages).values(input);
    await tx
      .update(conversations)
      .set({ updatedAt: new Date() })
      .where(eq(conversations.id, input.conversationId));
  });
}

export async function listMessages(
  tenantId: string,
  conversationId: string,
): Promise<StoredMessage[]> {
  return db
    .select({
      id: messages.id,
      role: messages.role,
      content: messages.content,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conversationId),
        eq(messages.tenantId, tenantId),
      ),
    )
    .orderBy(asc(messages.createdAt));
}
