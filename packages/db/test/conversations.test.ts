// Integration tests against the real Postgres from `docker compose up -d` —
// no mocks: this package's whole job is talking to that database correctly.

import { test, expect } from "bun:test";
import { randomUUID } from "node:crypto";
import type { MessagePart } from "@travel-agent/shared";
import {
  insertConversation,
  findConversation,
  insertMessage,
  listMessages,
} from "../src/conversations.ts";

const TENANT_A = `test-tenant-a-${randomUUID()}`;
const TENANT_B = `test-tenant-b-${randomUUID()}`;

const text = (t: string): MessagePart[] => [{ type: "text", text: t }];

test("a created conversation is findable by the same tenant", async () => {
  const id = await insertConversation(TENANT_A);
  const found = await findConversation(TENANT_A, id);
  expect(found?.id).toBe(id);
});

test("a conversation is not findable by a different tenant (P-4 scoping)", async () => {
  const id = await insertConversation(TENANT_A);
  const found = await findConversation(TENANT_B, id);
  expect(found).toBeUndefined();
});

test("messages are returned in insertion order", async () => {
  const conversationId = await insertConversation(TENANT_A);
  await insertMessage({
    tenantId: TENANT_A,
    conversationId,
    role: "user",
    parts: text("first"),
  });
  await insertMessage({
    tenantId: TENANT_A,
    conversationId,
    role: "assistant",
    parts: text("second"),
  });

  const messages = await listMessages(TENANT_A, conversationId);
  expect(messages.map((m) => m.role)).toEqual(["user", "assistant"]);
  expect(messages.map((m) => m.parts)).toEqual([text("first"), text("second")]);
});

test("a message round-trips its full parts (text + tool call/result)", async () => {
  const conversationId = await insertConversation(TENANT_A);
  const assistantParts: MessagePart[] = [
    {
      type: "tool-call",
      toolCallId: "c1",
      toolName: "search_flights",
      input: { to: "LIS" },
    },
    {
      type: "tool-result",
      toolCallId: "c1",
      toolName: "search_flights",
      output: { flights: [{ id: "fl_1" }] },
    },
    { type: "text", text: "found one" },
  ];
  await insertMessage({
    tenantId: TENANT_A,
    conversationId,
    role: "assistant",
    parts: assistantParts,
  });

  const [stored] = await listMessages(TENANT_A, conversationId);
  // The whole structured turn survives storage — not flattened to text (A1).
  expect(stored?.parts).toEqual(assistantParts);
});

test("messages from another tenant's conversation are never returned", async () => {
  const conversationId = await insertConversation(TENANT_A);
  await insertMessage({
    tenantId: TENANT_A,
    conversationId,
    role: "user",
    parts: text("secret"),
  });

  const messages = await listMessages(TENANT_B, conversationId);
  expect(messages).toEqual([]);
});
