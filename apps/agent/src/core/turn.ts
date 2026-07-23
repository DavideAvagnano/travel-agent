// One chat turn end to end, framework-agnostic (P-2): persist the user's
// message, run the loop, stream its parts to the caller, and persist the whole
// assistant turn once it completes. This is the orchestration the HTTP route
// used to hold inline (B1) — the route is now just translation.

import type { Message, MessagePart } from "@travel-agent/shared";
import { recordTurn } from "@travel-agent/core";
import { runAgent, coalesceTextParts, type AgentDeps } from "./agent.ts";
import type { AgentContext } from "./context.ts";
import { log, errorMessage } from "../logger.ts";

/**
 * Streams the assistant's parts as they are produced, and on normal completion
 * writes the exchange — the user's message and the assistant's reply — as one
 * atomic turn.
 *
 * Nothing is written before the reply is complete, on purpose. Persisting the
 * user's message up front looks harmless but leaves an unanswered question in
 * history whenever the turn does not finish (the client disconnects, the
 * provider fails): the next request would replay that question to the model,
 * and a client that retries would append it a second time. Either the whole
 * exchange happened, or none of it did.
 *
 * P3 note: a `confirm` tool (D8) pauses *inside* a turn, which this model
 * handles rather than fights — the paused turn is persisted as the unit it is,
 * pending call included, and resuming appends to it.
 *
 * `history` is the prior conversation (already loaded and scoped by the
 * caller); `ctx.conversationId` is where the turn is written.
 */
export async function* handleChatTurn(
  ctx: AgentContext,
  history: Message[],
  userText: string,
  deps?: Partial<AgentDeps>,
  signal?: AbortSignal,
): AsyncIterable<MessagePart> {
  const conversationId = ctx.conversationId;
  if (!conversationId) throw new Error("handleChatTurn: no conversationId");

  const started = performance.now();
  const userParts: MessagePart[] = [{ type: "text", text: userText }];
  const userMessage: Message = {
    id: crypto.randomUUID(),
    role: "user",
    parts: userParts,
  };

  const parts: MessagePart[] = [];
  try {
    for await (const part of runAgent(
      [...history, userMessage],
      ctx,
      deps,
      signal,
    )) {
      parts.push(part);
      yield part;
    }
  } catch (err) {
    // An abort is not a failure: the client is gone, so drop the partial turn
    // quietly rather than logging an error or persisting it (A5).
    if (signal?.aborted) {
      log("info", "chat.aborted", { conversationId, parts: parts.length });
      return;
    }
    log("error", "chat.failed", {
      conversationId,
      error: errorMessage(err),
      parts: parts.length,
    });
    throw err;
  }

  // Client gone before a clean finish: leave history without a turn nobody
  // asked to keep (A5).
  if (signal?.aborted) {
    log("info", "chat.aborted", { conversationId, parts: parts.length });
    return;
  }

  // Persist the canonical turn (text runs coalesced), not the raw delta
  // stream — a restored turn must render as it did live.
  const stored = coalesceTextParts(parts);
  await recordTurn(ctx.tenantId, conversationId, [
    { role: "user", parts: userParts },
    { role: "assistant", parts: stored },
  ]);
  log("info", "chat.done", {
    conversationId,
    parts: stored.length,
    latency_ms: Math.round(performance.now() - started),
  });
}
