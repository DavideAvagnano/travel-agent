"use client";

import { useState } from "react";
import type { Message } from "@travel-agent/shared";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Send } from "lucide-react";

const AGENT_URL = process.env.NEXT_PUBLIC_AGENT_URL ?? "http://localhost:8787";

export default function Page() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);

  // Append text to the last message when it is the assistant's (the one we are
  // streaming into). Reused by the token loop and the error path.
  function appendToAssistant(text: string) {
    setMessages((prev) => {
      const copy = prev.slice();
      const last = copy[copy.length - 1];
      if (last && last.role === "assistant") {
        copy[copy.length - 1] = { ...last, content: last.content + text };
      }
      return copy;
    });
  }

  async function send() {
    const text = input.trim();
    if (!text || busy) return;

    const outgoing: Message[] = [...messages, { role: "user", content: text }];
    setMessages([...outgoing, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);

    try {
      const res = await fetch(`${AGENT_URL}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: outgoing }),
      });
      if (!res.ok || !res.body) {
        throw new Error(`agent responded ${res.status}`);
      }

      // Read the plain text stream token by token.
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        appendToAssistant(decoder.decode(value, { stream: true }));
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      appendToAssistant(`\n[error: ${message}]`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-4 p-4 sm:p-6">
      <h1 className="text-sm font-medium text-muted-foreground">
        travel-agent · concierge
      </h1>

      <div className="flex flex-1 flex-col gap-3">
        {messages.length === 0 && (
          <p className="text-muted-foreground">
            Ask me anything about a trip. (I can only chat for now.)
          </p>
        )}
        {messages.map((m, i) => (
          <div
            key={i}
            className={cn(
              "max-w-[85%] rounded-xl px-3.5 py-2.5 text-sm whitespace-pre-wrap",
              m.role === "user"
                ? "self-end bg-primary text-primary-foreground"
                : "self-start bg-muted text-foreground",
            )}
          >
            {m.content || (m.role === "assistant" && busy ? "…" : "")}
          </div>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        className="flex gap-2"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Plan me 3 days in Rome…"
          className="border-input bg-background focus-visible:ring-ring flex-1 rounded-lg border px-3.5 py-2.5 text-sm outline-none focus-visible:ring-2"
        />
        <Button type="submit" disabled={busy}>
          <Send className="size-4" />
          Send
        </Button>
      </form>
    </main>
  );
}
