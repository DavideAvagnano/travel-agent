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
export const ChatRequestSchema = z.object({
  messages: z.array(MessageSchema).min(1),
});
export type ChatRequest = z.infer<typeof ChatRequestSchema>;
