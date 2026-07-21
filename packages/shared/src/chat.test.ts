// The contract is the one thing both apps depend on, so it is worth pinning.
// Pure: no network, no key.

import { test, expect } from "bun:test";
import { ChatRequestSchema, MessageSchema } from "./chat.ts";

test("accepts a well-formed chat request", () => {
  const result = ChatRequestSchema.safeParse({
    messages: [{ role: "user", content: "hi" }],
  });
  expect(result.success).toBe(true);
});

test("rejects an empty message list", () => {
  // The agent has nothing to answer with no messages; the contract says so.
  const result = ChatRequestSchema.safeParse({ messages: [] });
  expect(result.success).toBe(false);
});

test("rejects an unknown role", () => {
  const result = MessageSchema.safeParse({ role: "robot", content: "hi" });
  expect(result.success).toBe(false);
});
