// The HTTP shell, tested through Hono's app.request — no server, no port, and
// no LLM call: every case here is rejected before core/agent.ts runs, so
// nothing reaches the provider. (config.ts still validates env at import, so
// `bun test` needs OPENAI_API_KEY set — the root .env locally, a placeholder
// in CI.)

import { test, expect } from "bun:test";
import { createServer } from "../../src/http/server.ts";

const app = createServer();

test("GET /health returns ok", async () => {
  const res = await app.request("/health");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
});

test("POST /chat rejects an empty message list with 400", async () => {
  const res = await app.request("/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [] }),
  });
  expect(res.status).toBe(400);
});

test("POST /chat rejects a non-JSON body with 400", async () => {
  const res = await app.request("/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "not json",
  });
  expect(res.status).toBe(400);
});
