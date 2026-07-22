import { z } from "zod";

// A message is a list of ordered *parts*, not a flat string. This is the one
// shape used on the wire and in storage (D5/D11): an assistant turn can carry
// text plus the tool calls it made and their results, so multi-turn context
// survives (the model sees what it did last turn) and a reload can re-render
// tool activity — neither is possible once a turn is flattened to text.

export const TextPartSchema = z.object({
  type: z.literal("text"),
  text: z.string(),
});

export const ToolCallPartSchema = z.object({
  type: z.literal("tool-call"),
  toolCallId: z.string(),
  toolName: z.string(),
  input: z.unknown(),
});

export const ToolResultPartSchema = z.object({
  type: z.literal("tool-result"),
  toolCallId: z.string(),
  toolName: z.string(),
  output: z.unknown(),
});

export const MessagePartSchema = z.discriminatedUnion("type", [
  TextPartSchema,
  ToolCallPartSchema,
  ToolResultPartSchema,
]);
export type MessagePart = z.infer<typeof MessagePartSchema>;

// A stored/whole message. `role` is only user|assistant — the system prompt is
// never a stored turn — and `id`/`createdAt` are server-owned (the client no
// longer synthesizes keys, closing the restore-key gap).
export const MessageSchema = z.object({
  id: z.uuid(),
  role: z.enum(["user", "assistant"]),
  parts: z.array(MessagePartSchema),
  createdAt: z.string().optional(), // ISO, server-set
});
export type Message = z.infer<typeof MessageSchema>;

// What a client is allowed to send as the new turn: a user message with actual
// content. The server owns the assistant/system roles (P-4/P-5) — a client
// must never inject them — and an empty message is a no-op the loop should
// never be asked to answer. The server wraps this into a text part.
export const InboundMessageSchema = z.object({
  role: z.literal("user"),
  text: z.string().min(1),
});
export type InboundMessage = z.infer<typeof InboundMessageSchema>;

// POST /chat body. Validated on the server, inferred as a type on the client.
// At P2 the client sends only the new turn, not the whole history (D11): the
// server owns conversation state, keyed by `conversationId`. Omitting it
// starts a new conversation — the server returns its id via the
// `X-Conversation-Id` response header.
export const ChatRequestSchema = z.object({
  conversationId: z.uuid().optional(),
  message: InboundMessageSchema,
});
export type ChatRequest = z.infer<typeof ChatRequestSchema>;

// GET /conversations/:id response — lets a client that lost its in-memory
// state (a page refresh) rebuild it from the server, tool markers included.
export const ConversationSchema = z.object({
  id: z.uuid(),
  messages: z.array(MessageSchema),
});
export type Conversation = z.infer<typeof ConversationSchema>;
