// The hand-rolled loop, driven offline with a fake model and fake tools (C1):
// no network, no real tools, fully deterministic. The LLM boundary and the
// tool registry are injected via `deps`, so nothing here mocks a module.

import { test, expect } from "bun:test";
import { z } from "zod";
import type { Message, MessagePart } from "@travel-agent/shared";
import {
  runAgent,
  toLlmHistory,
  coalesceTextParts,
  type AgentDeps,
} from "../../src/core/agent.ts";
import type { stream, LlmMessage, LlmToolCall } from "../../src/llm.ts";
import type { AnyTool } from "../../src/core/tools/types.ts";

const ctx = { tenantId: "default", permissions: ["*"] };
const userMessage = (text: string): Message => ({
  id: crypto.randomUUID(),
  role: "user",
  parts: [{ type: "text", text }],
});

// A scripted model: each entry is one step's output (some streamed text and/or
// tool calls it wants run). `seen` captures the history it was handed each
// step, so a test can assert what the loop fed back to the model.
type Step = { text?: string; calls?: LlmToolCall[] };
function fakeModel(steps: Step[], seen?: LlmMessage[][]): typeof stream {
  let i = 0;
  return (opts) => {
    seen?.push(opts.messages);
    const step = steps[i++] ?? {};
    return {
      textStream: (async function* () {
        if (step.text) yield step.text;
      })(),
      toolCalls: Promise.resolve(step.calls ?? []),
    };
  };
}

async function collect(it: AsyncIterable<MessagePart>): Promise<MessagePart[]> {
  const out: MessagePart[] = [];
  for await (const part of it) out.push(part);
  return out;
}

test("a throwing tool becomes an error result and the turn still completes", async () => {
  const boom: AnyTool = {
    name: "boom",
    description: "always throws",
    args: z.object({}),
    kind: "read",
    risk: "safe",
    run: async () => {
      throw new Error("kaboom");
    },
  };
  const deps: Partial<AgentDeps> = {
    stream: fakeModel([
      { calls: [{ id: "c1", name: "boom", input: {} }] },
      { text: "recovered" },
    ]),
    tools: { boom },
  };

  const parts = await collect(runAgent([userMessage("hi")], ctx, deps));

  const result = parts.find((p) => p.type === "tool-result");
  expect(result).toMatchObject({ toolCallId: "c1", toolName: "boom" });
  // The failure surfaces as data, not an exception up the stack.
  expect((result as { output: { error?: string } }).output.error).toBeDefined();

  const text = parts
    .filter((p) => p.type === "text")
    .map((p) => (p as { text: string }).text)
    .join("");
  expect(text).toContain("recovered");
});

test("turn 2 sees turn 1's tool result (multi-turn context preserved)", async () => {
  const echo: AnyTool = {
    name: "echo",
    description: "echoes its args",
    args: z.object({ q: z.string() }),
    kind: "read",
    risk: "safe",
    run: async (args) => ({ echoed: (args as { q: string }).q }),
  };

  // Turn 1: the model calls `echo`, then answers.
  const turn1 = await collect(
    runAgent([userMessage("say hi")], ctx, {
      stream: fakeModel([
        { calls: [{ id: "c1", name: "echo", input: { q: "hi" } }] },
        { text: "done" },
      ]),
      tools: { echo },
    }),
  );
  const assistant1: Message = {
    id: crypto.randomUUID(),
    role: "assistant",
    parts: turn1,
  };

  // Turn 2: feed back the whole history and capture what the model receives.
  const seen: LlmMessage[][] = [];
  await collect(
    runAgent(
      [userMessage("say hi"), assistant1, userMessage("and again?")],
      ctx,
      { stream: fakeModel([{ text: "sure" }], seen), tools: { echo } },
    ),
  );

  const firstStepHistory = seen[0]!;
  const toolResult = firstStepHistory.find((m) => m.role === "tool");
  // Turn 1's tool output is in turn 2's context — not lost to a flattened turn.
  expect(toolResult).toMatchObject({
    toolName: "echo",
    output: { echoed: "hi" },
  });
});

test("an already-aborted turn does no model work", async () => {
  const seen: LlmMessage[][] = [];
  const controller = new AbortController();
  controller.abort();

  const parts = await collect(
    runAgent(
      [userMessage("hi")],
      ctx,
      { stream: fakeModel([{ text: "hello" }], seen), tools: {} },
      controller.signal,
    ),
  );

  expect(parts).toEqual([]); // nothing streamed
  expect(seen).toEqual([]); // the model was never called
});

test("budget exhaustion ends with a final tools-withheld answer, not a stub", async () => {
  const echo: AnyTool = {
    name: "echo",
    description: "echoes",
    args: z.object({ q: z.string() }),
    kind: "read",
    risk: "safe",
    run: async () => ({ ok: true }),
  };
  // The model asks for a tool on every allowed step, never concluding...
  const steps: Step[] = Array.from({ length: 6 }, () => ({
    calls: [{ id: "c1", name: "echo", input: { q: "x" } }],
  }));
  // ...so the loop spends its budget and makes one final tools-withheld call.
  steps.push({ text: "here is what I found so far" });
  const seen: LlmMessage[][] = [];

  const parts = await collect(
    runAgent([userMessage("loop")], ctx, {
      stream: fakeModel(steps, seen),
      tools: { echo },
    }),
  );

  const text = parts
    .filter((p) => p.type === "text")
    .map((p) => (p as { text: string }).text)
    .join("");
  expect(text).toContain("here is what I found so far");
  expect(text).not.toContain("[stopped");
  expect(seen).toHaveLength(7); // 6 loop steps + 1 final answer
});

test("the live history matches the one rebuilt from what was stored", async () => {
  // The invariant a reload must not break: the messages the loop feeds the
  // model are the same ones `toLlmHistory` reconstructs from the persisted
  // parts. Ground truth is not a hand-written expectation here — it is the
  // stored turn itself, run back through the restore path (P-7).
  const echo: AnyTool = {
    name: "echo",
    description: "echoes",
    args: z.object({ q: z.string() }),
    kind: "read",
    risk: "safe",
    run: async (args) => ({ echoed: (args as { q: string }).q }),
  };

  const user = userMessage("plan Rome");
  const seen: LlmMessage[][] = [];
  const streamed = await collect(
    runAgent([user], ctx, {
      // One step with a preamble *and* two calls at once — the two shapes that
      // used to differ between the live loop and a restored turn.
      stream: fakeModel(
        [
          {
            text: "let me look",
            calls: [
              { id: "c1", name: "echo", input: { q: "a" } },
              { id: "c2", name: "echo", input: { q: "b" } },
            ],
          },
          {}, // no text, no calls: the turn ends here
        ],
        seen,
      ),
      tools: { echo },
    }),
  );

  // What the second step received, versus what a reload would reconstruct
  // from the turn as it was persisted.
  const stored: Message = {
    id: crypto.randomUUID(),
    role: "assistant",
    parts: coalesceTextParts(streamed),
  };
  expect(seen[1]).toEqual(toLlmHistory([user, stored]));

  // And it is not vacuously true: the preamble and both tool results are in it.
  expect(seen[1]).toContainEqual({ role: "assistant", content: "let me look" });
  expect(seen[1]!.filter((m) => m.role === "tool")).toHaveLength(2);
});

test("coalesceTextParts merges delta runs but keeps runs split by a tool", () => {
  const streamed: MessagePart[] = [
    { type: "text", text: "search" },
    { type: "text", text: "ing " },
    { type: "text", text: "flights" },
    {
      type: "tool-call",
      toolCallId: "c1",
      toolName: "search_flights",
      input: {},
    },
    {
      type: "tool-result",
      toolCallId: "c1",
      toolName: "search_flights",
      output: {},
    },
    { type: "text", text: "here " },
    { type: "text", text: "you go" },
  ];

  expect(coalesceTextParts(streamed)).toEqual([
    { type: "text", text: "searching flights" },
    {
      type: "tool-call",
      toolCallId: "c1",
      toolName: "search_flights",
      input: {},
    },
    {
      type: "tool-result",
      toolCallId: "c1",
      toolName: "search_flights",
      output: {},
    },
    { type: "text", text: "here you go" },
  ]);
});

test("toLlmHistory expands stored parts back into loop messages", () => {
  const history: Message[] = [
    { id: "u1", role: "user", parts: [{ type: "text", text: "plan Rome" }] },
    {
      id: "a1",
      role: "assistant",
      parts: [
        {
          type: "tool-call",
          toolCallId: "c1",
          toolName: "search_hotels",
          input: { city: "Rome" },
        },
        {
          type: "tool-result",
          toolCallId: "c1",
          toolName: "search_hotels",
          output: { hotels: [] },
        },
        { type: "text", text: "no hotels found" },
      ],
    },
  ];

  expect(toLlmHistory(history)).toEqual([
    { role: "user", content: "plan Rome" },
    {
      role: "assistant",
      toolCalls: [{ id: "c1", name: "search_hotels", input: { city: "Rome" } }],
    },
    {
      role: "tool",
      toolCallId: "c1",
      toolName: "search_hotels",
      output: { hotels: [] },
    },
    { role: "assistant", content: "no hotels found" },
  ]);
});
