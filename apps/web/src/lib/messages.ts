// Adapt stored messages (the wire contract, `MessagePart[]`) into the AI SDK's
// UIMessage shape, so a restored transcript renders identically to a live one.
// Live, the SDK builds these parts from the stream itself; on restore we
// rebuild them from what the server persisted.

import type { UIMessage } from "@ai-sdk/react";
import type { Message, MessagePart } from "@travel-agent/shared";

type UIPart = UIMessage["parts"][number];

/** A stored tool-call and its later tool-result (paired by id) collapse back
 * into the single `dynamic-tool` part the SDK produces while streaming — same
 * shape, so the same render path (tool markers included) applies on reload. */
function toUIParts(parts: MessagePart[]): UIMessage["parts"] {
  const out: UIPart[] = [];
  const toolIndex = new Map<string, number>();
  for (const p of parts) {
    if (p.type === "text") {
      out.push({ type: "text", text: p.text });
    } else if (p.type === "tool-call") {
      toolIndex.set(p.toolCallId, out.length);
      out.push({
        type: "dynamic-tool",
        toolName: p.toolName,
        toolCallId: p.toolCallId,
        state: "input-available",
        input: p.input,
      } as UIPart);
    } else {
      const idx = toolIndex.get(p.toolCallId);
      const input =
        idx != null ? (out[idx] as { input?: unknown }).input : undefined;
      const resolved = {
        type: "dynamic-tool",
        toolName: p.toolName,
        toolCallId: p.toolCallId,
        state: "output-available",
        input,
        output: p.output,
      } as UIPart;
      if (idx != null) out[idx] = resolved;
      else out.push(resolved);
    }
  }
  return out;
}

/** Map stored messages to UIMessages, keeping the real db id as the key. */
export function toUIMessages(messages: Message[]): UIMessage[] {
  return messages.map((m) => ({
    id: m.id,
    role: m.role,
    parts: toUIParts(m.parts),
  }));
}
