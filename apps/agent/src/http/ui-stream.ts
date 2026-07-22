// The one place that frames agent parts as an AI SDK UI message stream (D5):
// text parts become a text-start/delta/end run; tool parts become
// input-available/output-available chunks. Pure — it takes an async iterable
// of parts and returns a stream — so it is unit-tested without a server, and
// the HTTP route no longer carries this state machine (B2).

import { createUIMessageStream, type UIMessageStreamWriter } from "ai";
import type { MessagePart } from "@travel-agent/shared";
import { assertNever } from "../assert.ts";

const CUT_SHORT = "the reply was cut short — please try again";

/** Frame `parts` as a UI message stream. Consuming the returned stream drives
 * the iterable to completion (including any persistence its producer does on
 * finish). Errors are reported to the client as a generic message — details
 * are the producer's to log. */
export function toUIMessageStream(parts: AsyncIterable<MessagePart>) {
  return createUIMessageStream({
    execute: async ({ writer }) => {
      const text = textRun(writer);
      for await (const part of parts) {
        switch (part.type) {
          case "text":
            text.delta(part.text);
            break;
          case "tool-call":
            text.end();
            writer.write({
              type: "tool-input-available",
              toolCallId: part.toolCallId,
              toolName: part.toolName,
              input: part.input,
            });
            break;
          case "tool-result":
            writer.write({
              type: "tool-output-available",
              toolCallId: part.toolCallId,
              output: part.output,
            });
            break;
          default:
            assertNever(part);
        }
      }
      text.end();
    },
    onError: () => CUT_SHORT,
  });
}

// A single lazily-opened text run: consecutive text deltas share one id, and a
// tool call (or the end of the stream) closes it. Text after a tool call opens
// a fresh run — exactly what the client expects to render ordered parts.
function textRun(writer: UIMessageStreamWriter) {
  let id: string | null = null;
  return {
    delta(delta: string) {
      if (!id) {
        id = crypto.randomUUID();
        writer.write({ type: "text-start", id });
      }
      writer.write({ type: "text-delta", id, delta });
    },
    end() {
      if (!id) return;
      writer.write({ type: "text-end", id });
      id = null;
    },
  };
}
