// The HTTP shell. Thin on purpose (ADR D4/P-2): it translates HTTP to core
// calls and back, and knows nothing about how a reply is produced. Swapping
// Hono for another framework touches only this file.

import { Hono } from "hono";
import { cors } from "hono/cors";
import { stream as honoStream } from "hono/streaming";
import { ChatRequestSchema } from "@travel-agent/shared";
import { runAgent } from "../core/agent.ts";
import { DEFAULT_CONTEXT } from "../core/context.ts";
import { config } from "../config.ts";
import { log, errorMessage } from "../logger.ts";

export function createServer() {
  const app = new Hono();

  // Only the web origin may call the agent from a browser.
  app.use("/*", cors({ origin: config.webOrigin }));

  app.get("/health", (c) => c.json({ ok: true }));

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

    log("info", "chat.start", { messages: parsed.data.messages.length });
    const started = performance.now();

    // Still a plain text stream (unchanged from P0): the acceptance bar for
    // P1 is tool calls visible in the logs, not in the client. Surfacing tool
    // calls to the browser as structured parts is a UI concern for whenever
    // the client actually needs to render them — not yet.
    return honoStream(c, async (s) => {
      let chars = 0;
      try {
        for await (const chunk of runAgent(
          parsed.data.messages,
          DEFAULT_CONTEXT,
        )) {
          chars += chunk.length;
          await s.write(chunk);
        }
        log("info", "chat.done", {
          chars,
          latency_ms: Math.round(performance.now() - started),
        });
      } catch (err) {
        // Mid-stream failure: log it, and tell the reader rather than hang.
        log("error", "chat.failed", { error: errorMessage(err), chars });
        await s.write("\n[the reply was cut short — please try again]");
      }
    });
  });

  return app;
}
