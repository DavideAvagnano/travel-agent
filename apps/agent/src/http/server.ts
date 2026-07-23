// The HTTP shell. Thin on purpose (ADR D4/P-2): it translates HTTP to core
// calls and back, and knows nothing about how a reply is produced. Swapping
// Hono for another framework touches only this file.

import { Hono } from "hono";
import { cors } from "hono/cors";
import { createUIMessageStreamResponse } from "ai";
import { z } from "zod";
import { ChatRequestSchema, ConversationSchema } from "@travel-agent/shared";
import { getConversation, getOrCreateConversation } from "@travel-agent/core";
import { handleChatTurn } from "../core/turn.ts";
import { toUIMessageStream } from "./ui-stream.ts";
import { HARDCODED_TENANT_ID } from "../core/context.ts";
import { config } from "../config.ts";
import { log } from "../logger.ts";

const CONVERSATION_ID_HEADER = "X-Conversation-Id";

export function createServer() {
  const app = new Hono();

  // Only the web origin may call the agent from a browser. The conversation
  // id is a custom response header, so it needs an explicit CORS exposure —
  // otherwise the browser's fetch() can read the body but not this header.
  app.use(
    "/*",
    cors({
      origin: config.webOrigin,
      exposeHeaders: [CONVERSATION_ID_HEADER],
    }),
  );

  app.get("/health", (c) => c.json({ ok: true }));

  // Lets a client that lost its in-memory state (a page refresh) rebuild it
  // (D11) — the trigger P1 left for P2.
  app.get("/conversations/:id", async (c) => {
    const id = z.uuid().safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "invalid conversation id" }, 400);

    const found = await getConversation(HARDCODED_TENANT_ID, id.data);
    if (!found) return c.json({ error: "conversation not found" }, 404);
    return c.json(
      ConversationSchema.parse({ id: found.id, messages: found.history }),
    );
  });

  app.post("/chat", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = ChatRequestSchema.safeParse(body);
    if (!parsed.success) {
      log("warn", "chat.rejected", { issues: parsed.error.issues.length });
      return c.json(
        { error: "invalid request", issues: parsed.error.issues },
        400,
      );
    }

    const tenantId = HARDCODED_TENANT_ID;
    const { id: conversationId, history } = await getOrCreateConversation(
      tenantId,
      parsed.data.conversationId,
    );
    log("info", "chat.start", { conversationId, history: history.length });

    const parts = handleChatTurn(
      { tenantId, permissions: ["*"], conversationId },
      history,
      parsed.data.message.text,
      undefined,
      c.req.raw.signal,
    );

    return createUIMessageStreamResponse({
      stream: toUIMessageStream(parts),
      headers: { [CONVERSATION_ID_HEADER]: conversationId },
    });
  });

  return app;
}
