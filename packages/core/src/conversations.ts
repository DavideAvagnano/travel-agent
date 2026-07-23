// D11: conversation state behind a stable interface, Postgres-backed since
// P2 (there was no run state to abstract before tools existed at P1, so the
// interface arrives directly with its real implementation — no throwaway
// in-memory version to retrofit).

import type { Message, MessagePart } from "@travel-agent/shared";
import {
  insertConversation,
  findConversation,
  insertMessages,
  listMessages,
} from "@travel-agent/db";

/** Loads a conversation's history by id, if it exists and belongs to this
 * tenant. A pure read — unlike `getOrCreateConversation`, never creates one. */
export async function getConversation(
  tenantId: string,
  conversationId: string,
): Promise<{ id: string; history: Message[] } | undefined> {
  const existing = await findConversation(tenantId, conversationId);
  if (!existing) return undefined;
  const stored = await listMessages(tenantId, conversationId);
  return {
    id: conversationId,
    history: stored.map((m) => ({
      id: m.id,
      role: m.role,
      parts: m.parts,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

/** Loads a conversation's history by id, or starts a new one if the id is
 * missing or does not belong to this tenant. */
export async function getOrCreateConversation(
  tenantId: string,
  conversationId?: string,
): Promise<{ id: string; history: Message[] }> {
  if (conversationId) {
    const existing = await getConversation(tenantId, conversationId);
    if (existing) return existing;
  }
  return { id: await insertConversation(tenantId), history: [] };
}

export type TurnMessage = { role: "user" | "assistant"; parts: MessagePart[] };

/** Append a completed turn — the user's message and everything the assistant
 * produced answering it — as one atomic unit. The caller hands over both
 * together precisely so history can never hold a question whose answer was
 * abandoned mid-flight (an abort, a provider failure), which would otherwise
 * be replayed to the model as an unanswered turn on the next request. */
export async function recordTurn(
  tenantId: string,
  conversationId: string,
  messages: TurnMessage[],
): Promise<void> {
  await insertMessages({ tenantId, conversationId, messages });
}
