// The parts→UI-stream framing, tested without a server (B2). Feed an async
// iterable of parts, read the emitted chunks, assert the text-run state
// machine and tool framing.

import { test, expect } from "bun:test";
import type { MessagePart } from "@travel-agent/shared";
import { toUIMessageStream } from "../../src/http/ui-stream.ts";

async function* iter(list: MessagePart[]): AsyncIterable<MessagePart> {
  for (const p of list) yield p;
}

async function readChunks(
  stream: ReadableStream<{ type: string; [k: string]: unknown }>,
) {
  const chunks: { type: string; [k: string]: unknown }[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  return chunks;
}

test("text before and after a tool call become two separate text runs", async () => {
  const chunks = await readChunks(
    toUIMessageStream(
      iter([
        { type: "text", text: "searching " },
        {
          type: "tool-call",
          toolCallId: "c1",
          toolName: "search_flights",
          input: { to: "LIS" },
        },
        {
          type: "tool-result",
          toolCallId: "c1",
          toolName: "search_flights",
          output: { flights: [] },
        },
        { type: "text", text: "here you go" },
      ]),
    ),
  );

  const types = chunks.map((c) => c.type);

  // Two distinct text runs, each opened and closed exactly once.
  expect(types.filter((t) => t === "text-start")).toHaveLength(2);
  expect(types.filter((t) => t === "text-end")).toHaveLength(2);

  // Deltas carry the text through in order.
  const delta = chunks
    .filter((c) => c.type === "text-delta")
    .map((c) => c.delta)
    .join("");
  expect(delta).toBe("searching here you go");

  // The tool is framed input-then-output, between the two text runs.
  const iInput = types.indexOf("tool-input-available");
  const iOutput = types.indexOf("tool-output-available");
  const iSecondStart = types.indexOf("text-start", types.indexOf("text-end"));
  expect(iInput).toBeGreaterThan(-1);
  expect(iOutput).toBeGreaterThan(iInput);
  expect(iSecondStart).toBeGreaterThan(iOutput);

  const input = chunks.find((c) => c.type === "tool-input-available");
  expect(input).toMatchObject({ toolName: "search_flights", toolCallId: "c1" });
  const output = chunks.find((c) => c.type === "tool-output-available");
  expect(output).toMatchObject({ toolCallId: "c1", output: { flights: [] } });
});
