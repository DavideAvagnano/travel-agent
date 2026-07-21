// The HTTP shell, tested through Hono's app.request. The 400/404 cases here
// are rejected by schema/lookup before core/agent.ts runs, so no LLM call is
// made — but @travel-agent/core pulls in @travel-agent/db, which validates
// DATABASE_URL at import time and is exercised by the 404 case, so
// `docker compose up -d` must be running for this file to even import.

import { test, expect } from "bun:test";
import { createServer } from "../../src/http/server.ts";

const app = createServer();

test("GET /health returns ok", async () => {
  const res = await app.request("/health");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
});

test("POST /chat rejects a request with no message", async () => {
  const res = await app.request("/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
  expect(res.status).toBe(400);
});

test("POST /chat rejects a non-uuid conversation id", async () => {
  const res = await app.request("/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      conversationId: "not-a-uuid",
      message: { role: "user", content: "hi" },
    }),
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

test("GET /conversations/:id rejects a non-uuid id with 400", async () => {
  const res = await app.request("/conversations/not-a-uuid");
  expect(res.status).toBe(400);
});

test("GET /conversations/:id returns 404 for an id that does not exist", async () => {
  const res = await app.request(
    "/conversations/00000000-0000-0000-0000-000000000000",
  );
  expect(res.status).toBe(404);
});
