// Thin delegation over @travel-agent/db — a smoke test that the use-case
// wiring is correct, not a re-test of the db package's own coverage.

import { test, expect } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  getConversation,
  getOrCreateConversation,
  recordMessage,
} from "../src/conversations.ts";

const TENANT = `test-tenant-${randomUUID()}`;

test("getOrCreateConversation starts a new one when no id is given", async () => {
  const { id, history } = await getOrCreateConversation(TENANT);
  expect(id).toBeTruthy();
  expect(history).toEqual([]);
});

test("a recorded message shows up in the next getConversation call", async () => {
  const { id } = await getOrCreateConversation(TENANT);
  await recordMessage(TENANT, id, { role: "user", content: "plan Rome" });

  const found = await getConversation(TENANT, id);
  expect(found?.history).toEqual([{ role: "user", content: "plan Rome" }]);
});

test("getOrCreateConversation resumes an existing conversation's history", async () => {
  const { id } = await getOrCreateConversation(TENANT);
  await recordMessage(TENANT, id, { role: "user", content: "hi" });
  await recordMessage(TENANT, id, { role: "assistant", content: "hello!" });

  const resumed = await getOrCreateConversation(TENANT, id);
  expect(resumed.id).toBe(id);
  expect(resumed.history).toEqual([
    { role: "user", content: "hi" },
    { role: "assistant", content: "hello!" },
  ]);
});

test("an unknown conversation id falls back to a brand new conversation", async () => {
  const fake = "00000000-0000-0000-0000-000000000000";
  const { id, history } = await getOrCreateConversation(TENANT, fake);
  expect(id).not.toBe(fake);
  expect(history).toEqual([]);
});
