"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchConversation } from "@/lib/agent";
import {
  getStoredConversationId,
  clearStoredConversationId,
} from "@/lib/conversation-store";
import { toUIMessages } from "@/lib/messages";
import { Chat } from "@/components/chat";
import { Spinner } from "@/components/ui/spinner";

/** Rebuilds state from the server on load (D11's trigger for P2: a refresh
 * used to lose everything, because the client — not the server — was the
 * only place holding history). Gated on the restore fetch so `useChat` is
 * only ever mounted once with the right initial messages and id — it does
 * not react to `messages`/`id` changing after the first render. */
export default function Page() {
  const [storedId, setStoredId] = useState<string | undefined>();
  const [hydrated, setHydrated] = useState(false);
  const [resetNonce, setResetNonce] = useState(0);

  useEffect(() => {
    setStoredId(getStoredConversationId());
    setHydrated(true);
  }, []);

  const restoreQuery = useQuery({
    queryKey: ["conversation", storedId],
    queryFn: () => fetchConversation(storedId!),
    enabled: hydrated && !!storedId,
  });

  if (!hydrated || restoreQuery.isLoading) {
    return (
      <main className="mx-auto flex h-dvh max-w-2xl flex-col p-4 sm:p-6 items-center justify-center">
        <Spinner className="size-10" />
      </main>
    );
  }

  if (restoreQuery.data === null && storedId) {
    clearStoredConversationId();
  }

  return (
    <Chat
      key={`${restoreQuery.data?.id ?? "new"}:${resetNonce}`}
      initialMessages={toUIMessages(restoreQuery.data?.messages ?? [])}
      initialConversationId={restoreQuery.data?.id}
      onReset={() => {
        clearStoredConversationId();
        setStoredId(undefined);
        setResetNonce((n) => n + 1);
      }}
    />
  );
}
