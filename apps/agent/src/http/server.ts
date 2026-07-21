// The HTTP shell. Thin on purpose (ADR D4/P-2): it translates HTTP to core
// calls and back, and knows nothing about how a reply is produced. Swapping
// Hono for another framework touches only this file.

import { Hono } from "hono";
import { cors } from "hono/cors";
import { stream as honoStream } from "hono/streaming";
import { z } from "zod";
import { ChatRequestSchema, ConversationSchema } from "@travel-agent/shared";
import {
  getConversation,
  getOrCreateConversation,
  recordMessage,
} from "@travel-agent/core";
import { runAgent } from "../core/agent.ts";
import { HARDCODED_TENANT_ID } from "../core/context.ts";
import { config } from "../config.ts";
import { log, errorMessage } from "../logger.ts";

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
    await recordMessage(tenantId, conversationId, parsed.data.message);
    const messages = [...history, parsed.data.message];

    c.header(CONVERSATION_ID_HEADER, conversationId);
    log("info", "chat.start", { conversationId, messages: messages.length });
    const started = performance.now();

    // Still a plain text stream (unchanged from P0): the acceptance bar for
    // P1/P2 is tool calls visible in the logs and state visible in Postgres,
    // not structured parts in the client. That's a UI concern for whenever
    // the client actually needs to render them — not yet.
    return honoStream(c, async (s) => {
      let text = "";
      try {
        for await (const chunk of runAgent(messages, {
          tenantId,
          permissions: ["*"],
          conversationId,
        })) {
          text += chunk;
          await s.write(chunk);
        }
        await recordMessage(tenantId, conversationId, {
          role: "assistant",
          content: text,
        });
        log("info", "chat.done", {
          conversationId,
          chars: text.length,
          latency_ms: Math.round(performance.now() - started),
        });
      } catch (err) {
        // Mid-stream failure: log it, tell the reader rather than hang, and
        // leave the assistant's (incomplete) turn out of persisted history.
        log("error", "chat.failed", {
          conversationId,
          error: errorMessage(err),
          chars: text.length,
        });
        await s.write("\n[the reply was cut short — please try again]");
      }
    });
  });

  return app;
}
