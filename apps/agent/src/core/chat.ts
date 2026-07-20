// The agent core. Framework-agnostic on purpose (ADR P-2): it imports no Hono,
// no HTTP, nothing about transport. It takes messages and returns a token
// stream. At P1 this becomes the tool-calling loop; the signature stays.

import type { Message } from "@travel-agent/shared";
import { stream } from "../llm.ts";

const SYSTEM =
  "You are a travel concierge. For now you only chat — you cannot yet search " +
  "flights or book anything. Be helpful, concise, and honest about what you " +
  "can and cannot do.";

/** One turn: given the conversation, stream the assistant's reply. */
export function chat(messages: Message[]): AsyncIterable<string> {
  return stream({ system: SYSTEM, messages });
}
