// The client-side layer that talks to the agent HTTP service (apps/agent).
// Everything the browser sends to or reads from that service goes through here
// — the base URL, the conversation-id header, and the two operations the UI
// needs: restore a conversation, and open the streaming chat transport. UI
// components never build agent URLs or read agent headers directly.

import type { UIMessage } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import type { Conversation } from "@travel-agent/shared";

const AGENT_URL = process.env.NEXT_PUBLIC_AGENT_URL ?? "http://localhost:8787";

// The server mints the conversation id and returns it on this response header
// (D11): there is no id to send on the very first message, so it is read back
// out of the response and threaded into every request after.
const CONVERSATION_ID_HEADER = "X-Conversation-Id";

/** Load a stored conversation for restore, or `null` if it no longer exists
 * (404) — a page refresh rebuilds its state from this (D11's P2 trigger). */
export async function fetchConversation(
  id: string,
): Promise<Conversation | null> {
  const res = await fetch(`${AGENT_URL}/conversations/${id}`);
  return res.ok ? ((await res.json()) as Conversation) : null;
}

/**
 * Build the AI SDK transport wired to `POST /chat`. It adapts the request body
 * to the agent's contract (`ChatRequestSchema` — only the new user turn, not
 * the whole history) and threads the server-minted conversation id:
 * `getConversationId` supplies the current id on each send, and
 * `onConversationId` fires when the server returns a new one so the caller can
 * persist it. Persistence itself is the caller's concern, not this layer's.
 */
export function createChatTransport(opts: {
  getConversationId: () => string | undefined;
  onConversationId: (id: string) => void;
}): DefaultChatTransport<UIMessage> {
  return new DefaultChatTransport({
    api: `${AGENT_URL}/chat`,
    // Cast: Bun's `typeof fetch` also carries a static `preconnect`, which this
    // wrapper has no reason to implement or forward.
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const res = await fetch(input, init);
      const id = res.headers.get(CONVERSATION_ID_HEADER);
      if (id && id !== opts.getConversationId()) opts.onConversationId(id);
      return res;
    }) as typeof fetch,
    prepareSendMessagesRequest: ({ messages }) => {
      const last = messages[messages.length - 1];
      const text =
        last?.parts
          .filter((p) => p.type === "text")
          .map((p) => p.text)
          .join("") ?? "";
      return {
        body: {
          conversationId: opts.getConversationId(),
          message: { role: "user", text },
        },
      };
    },
  });
}
