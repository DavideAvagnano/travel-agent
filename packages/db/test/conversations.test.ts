// Integration tests against the real Postgres from `docker compose up -d` —
// no mocks: this package's whole job is talking to that database correctly.

import { test, expect } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  insertConversation,
  findConversation,
  insertMessage,
  listMessages,
} from "../src/conversations.ts";

const TENANT_A = `test-tenant-a-${randomUUID()}`;
const TENANT_B = `test-tenant-b-${randomUUID()}`;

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
    content: "first",
  });
  await insertMessage({
    tenantId: TENANT_A,
    conversationId,
    role: "assistant",
    content: "second",
  });

  const messages = await listMessages(TENANT_A, conversationId);
  expect(messages.map((m) => m.content)).toEqual(["first", "second"]);
  expect(messages.map((m) => m.role)).toEqual(["user", "assistant"]);
});

test("messages from another tenant's conversation are never returned", async () => {
  const conversationId = await insertConversation(TENANT_A);
  await insertMessage({
    tenantId: TENANT_A,
    conversationId,
    role: "user",
    content: "secret",
  });

  const messages = await listMessages(TENANT_B, conversationId);
  expect(messages).toEqual([]);
});
