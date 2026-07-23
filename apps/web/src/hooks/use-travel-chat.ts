"use client";

import { useMemo, useRef } from "react";
import { useChat, type UIMessage } from "@ai-sdk/react";
import { createChatTransport } from "@/lib/agent";
import { setStoredConversationId } from "@/lib/conversation-store";

/** Wires `useChat` to the agent via the API layer. The current conversation id
 * lives in a ref (the transport needs it synchronously on each send); when the
 * server returns a new one, it is mirrored into the ref and persisted so a
 * later reload can restore the conversation. */
export function useTravelChat(
  initialMessages: UIMessage[],
  initialConversationId: string | undefined,
) {
  const conversationIdRef = useRef(initialConversationId);

  const transport = useMemo(
    () =>
      createChatTransport({
        getConversationId: () => conversationIdRef.current,
        onConversationId: (id) => {
          conversationIdRef.current = id;
          setStoredConversationId(id);
        },
      }),
    [],
  );

  return useChat({ messages: initialMessages, transport });
}
