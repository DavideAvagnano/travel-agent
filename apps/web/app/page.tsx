"use client";

import { useState } from "react";
import type { Message } from "@travel-agent/shared";

const AGENT_URL = process.env.NEXT_PUBLIC_AGENT_URL ?? "http://localhost:8787";

export default function Page() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);

  // Append text to the last message when it is the assistant's (the one we are
  // streaming into). Kept as a helper so both the token loop and the error
  // path reuse it.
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
    <main
      style={{
        maxWidth: 720,
        margin: "0 auto",
        padding: "2rem 1rem",
        display: "flex",
        flexDirection: "column",
        gap: "1rem",
        minHeight: "100dvh",
      }}
    >
      <h1 style={{ fontSize: "1.1rem", opacity: 0.8, margin: 0 }}>
        travel-agent · concierge
      </h1>

      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          gap: "0.75rem",
        }}
      >
        {messages.length === 0 && (
          <p style={{ opacity: 0.5 }}>
            Ask me anything about a trip. (I can only chat for now.)
          </p>
        )}
        {messages.map((m, i) => (
          <div
            key={i}
            style={{
              alignSelf: m.role === "user" ? "flex-end" : "flex-start",
              maxWidth: "85%",
              padding: "0.6rem 0.85rem",
              borderRadius: 12,
              whiteSpace: "pre-wrap",
              background: m.role === "user" ? "#2563eb" : "#1b1d24",
            }}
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
        style={{ display: "flex", gap: "0.5rem" }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Plan me 3 days in Rome…"
          style={{
            flex: 1,
            padding: "0.7rem 0.9rem",
            borderRadius: 10,
            border: "1px solid #2a2c34",
            background: "#111318",
            color: "inherit",
          }}
        />
        <button
          type="submit"
          disabled={busy}
          style={{
            padding: "0.7rem 1.1rem",
            borderRadius: 10,
            border: "none",
            background: busy ? "#374151" : "#2563eb",
            color: "white",
            cursor: busy ? "default" : "pointer",
          }}
        >
          Send
        </button>
      </form>
    </main>
  );
}
