// The contract is the one thing both apps depend on, so it is worth pinning.
// Pure: no network, no key.

import { test, expect } from "bun:test";
import {
  ChatRequestSchema,
  ConversationSchema,
  MessageSchema,
} from "../src/chat.ts";

test("accepts a chat request with no conversation id (starts a new one)", () => {
  const result = ChatRequestSchema.safeParse({
    message: { role: "user", content: "hi" },
  });
  expect(result.success).toBe(true);
});

test("accepts a chat request continuing an existing conversation", () => {
  const result = ChatRequestSchema.safeParse({
    conversationId: "550e8400-e29b-41d4-a716-446655440000",
    message: { role: "user", content: "and then?" },
  });
  expect(result.success).toBe(true);
});

test("rejects a non-uuid conversation id", () => {
  const result = ChatRequestSchema.safeParse({
    conversationId: "not-a-uuid",
    message: { role: "user", content: "hi" },
  });
  expect(result.success).toBe(false);
});

test("rejects a request with no message", () => {
  const result = ChatRequestSchema.safeParse({});
  expect(result.success).toBe(false);
});

test("rejects an unknown role", () => {
  const result = MessageSchema.safeParse({ role: "robot", content: "hi" });
  expect(result.success).toBe(false);
});

test("parses a conversation history response", () => {
  const result = ConversationSchema.safeParse({
    id: "550e8400-e29b-41d4-a716-446655440000",
    messages: [{ role: "user", content: "hi" }],
  });
  expect(result.success).toBe(true);
});
