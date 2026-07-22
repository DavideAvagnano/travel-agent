// The contract is the one thing both apps depend on, so it is worth pinning.
// Pure: no network, no key.

import { test, expect } from "bun:test";
import {
  ChatRequestSchema,
  ConversationSchema,
  MessagePartSchema,
} from "../src/chat.ts";

const UUID = "550e8400-e29b-41d4-a716-446655440000";

test("accepts a chat request with no conversation id (starts a new one)", () => {
  const result = ChatRequestSchema.safeParse({
    message: { role: "user", text: "hi" },
  });
  expect(result.success).toBe(true);
});

test("accepts a chat request continuing an existing conversation", () => {
  const result = ChatRequestSchema.safeParse({
    conversationId: UUID,
    message: { role: "user", text: "and then?" },
  });
  expect(result.success).toBe(true);
});

test("rejects a non-uuid conversation id", () => {
  const result = ChatRequestSchema.safeParse({
    conversationId: "not-a-uuid",
    message: { role: "user", text: "hi" },
  });
  expect(result.success).toBe(false);
});

test("rejects a request with no message", () => {
  const result = ChatRequestSchema.safeParse({});
  expect(result.success).toBe(false);
});

test("rejects a chat request with empty message text", () => {
  const result = ChatRequestSchema.safeParse({
    message: { role: "user", text: "" },
  });
  expect(result.success).toBe(false);
});

test("rejects a chat request whose message is not from the user", () => {
  // The server owns the assistant/system roles — a client cannot inject them.
  const result = ChatRequestSchema.safeParse({
    message: { role: "assistant", text: "I am the model" },
  });
  expect(result.success).toBe(false);
});

test("MessagePart accepts each of the three part shapes", () => {
  expect(
    MessagePartSchema.safeParse({ type: "text", text: "hi" }).success,
  ).toBe(true);
  expect(
    MessagePartSchema.safeParse({
      type: "tool-call",
      toolCallId: "c1",
      toolName: "search_flights",
      input: { to: "LIS" },
    }).success,
  ).toBe(true);
  expect(
    MessagePartSchema.safeParse({
      type: "tool-result",
      toolCallId: "c1",
      toolName: "search_flights",
      output: { flights: [] },
    }).success,
  ).toBe(true);
});

test("MessagePart rejects an unknown part type", () => {
  const result = MessagePartSchema.safeParse({ type: "image", url: "x" });
  expect(result.success).toBe(false);
});

test("parses a conversation history response carrying parts and ids", () => {
  const result = ConversationSchema.safeParse({
    id: UUID,
    messages: [
      { id: UUID, role: "user", parts: [{ type: "text", text: "hi" }] },
      {
        id: "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
        role: "assistant",
        parts: [
          {
            type: "tool-call",
            toolCallId: "c1",
            toolName: "search_hotels",
            input: {},
          },
          {
            type: "tool-result",
            toolCallId: "c1",
            toolName: "search_hotels",
            output: { hotels: [] },
          },
          { type: "text", text: "here you go" },
        ],
      },
    ],
  });
  expect(result.success).toBe(true);
});
