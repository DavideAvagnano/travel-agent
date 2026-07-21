import { z } from "zod";

// A conversation turn. Kept minimal on purpose: at P0 a message is just text.
// It gains structure (tool calls, parts) at P1, when the agent has tools.
export const RoleSchema = z.enum(["user", "assistant", "system"]);
export type Role = z.infer<typeof RoleSchema>;

export const MessageSchema = z.object({
  role: RoleSchema,
  content: z.string(),
});
export type Message = z.infer<typeof MessageSchema>;

// POST /chat body. Validated on the server, inferred as a type on the client.
// At P2 the client sends only the new turn, not the whole history (D11): the
// server owns conversation state, keyed by `conversationId`. Omitting it
// starts a new conversation — the server returns its id via the
// `X-Conversation-Id` response header.
export const ChatRequestSchema = z.object({
  conversationId: z.uuid().optional(),
  message: MessageSchema,
});
export type ChatRequest = z.infer<typeof ChatRequestSchema>;

// GET /conversations/:id response — lets a client that lost its in-memory
// state (a page refresh) rebuild it from the server.
export const ConversationSchema = z.object({
  id: z.uuid(),
  messages: z.array(MessageSchema),
});
export type Conversation = z.infer<typeof ConversationSchema>;
