// The turn's orchestration: what gets streamed, and what ends up in history.
// The model and the tools are faked (the loop's own `deps`), but persistence
// is real — this file's whole subject is what the database holds afterwards,
// so it runs against the Postgres from `docker compose up -d`, and ground
// truth is the conversation read back, never an in-memory spy (P-7).

import { test, expect } from "bun:test";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { MessagePart } from "@travel-agent/shared";
import { getOrCreateConversation, getConversation } from "@travel-agent/core";
import { handleChatTurn } from "../../src/core/turn.ts";
import type { AgentContext } from "../../src/core/context.ts";
import type { stream, LlmToolCall } from "../../src/llm.ts";
import type { AnyTool } from "../../src/core/tools/types.ts";

// A tenant of its own, so these turns never land in the "default" tenant that
// manual/dev traffic uses.
const TENANT = `test-tenant-${randomUUID()}`;

type Step = { text?: string; calls?: LlmToolCall[] };
function fakeModel(steps: Step[]): typeof stream {
  let i = 0;
  return () => {
    const step = steps[i++] ?? {};
    return {
      textStream: (async function* () {
        if (step.text) yield step.text;
      })(),
      toolCalls: Promise.resolve(step.calls ?? []),
    };
  };
}

/** A model that dies partway through streaming, the way a provider outage
 * looks from here. */
function failingModel(afterText: string): typeof stream {
  return () => ({
    textStream: (async function* () {
      yield afterText;
      throw new Error("provider exploded");
    })(),
    toolCalls: Promise.resolve([]),
  });
}

const echo: AnyTool = {
  name: "echo",
  description: "echoes its args",
  args: z.object({ q: z.string() }),
  kind: "read",
  risk: "safe",
  run: async (args) => ({ echoed: (args as { q: string }).q }),
};

async function freshContext(): Promise<AgentContext> {
  const { id } = await getOrCreateConversation(TENANT);
  return { tenantId: TENANT, permissions: ["*"], conversationId: id };
}

async function drain(it: AsyncIterable<MessagePart>): Promise<MessagePart[]> {
  const out: MessagePart[] = [];
  for await (const part of it) out.push(part);
  return out;
}

test("a completed turn stores the question and the answer, in that order", async () => {
  const ctx = await freshContext();
  const streamed = await drain(
    handleChatTurn(ctx, [], "plan Rome", {
      stream: fakeModel([
        { text: "sure, " },
        { text: "here you go" }, // a second step only happens after a tool call
      ]),
      tools: {},
    }),
  );

  expect(streamed).toEqual([{ type: "text", text: "sure, " }]);

  const stored = await getConversation(TENANT, ctx.conversationId!);
  expect(stored?.history.map((m) => m.role)).toEqual(["user", "assistant"]);
  expect(stored?.history[0]?.parts).toEqual([
    { type: "text", text: "plan Rome" },
  ]);
  // Stored coalesced, not one part per delta — a reload must render as it did
  // live.
  expect(stored?.history[1]?.parts).toEqual([{ type: "text", text: "sure, " }]);
});

test("tool activity is persisted with the turn, not flattened away", async () => {
  const ctx = await freshContext();
  await drain(
    handleChatTurn(ctx, [], "echo please", {
      stream: fakeModel([
        {
          text: "looking",
          calls: [{ id: "c1", name: "echo", input: { q: "x" } }],
        },
        { text: "done" },
      ]),
      tools: { echo },
    }),
  );

  const stored = await getConversation(TENANT, ctx.conversationId!);
  const assistant = stored?.history[1];
  expect(assistant?.parts.map((p) => p.type)).toEqual([
    "text",
    "tool-call",
    "tool-result",
    "text",
  ]);
  expect(assistant?.parts[2]).toMatchObject({
    toolCallId: "c1",
    toolName: "echo",
    output: { echoed: "x" },
  });
});

test("a turn the model failed midway leaves no trace in history", async () => {
  const ctx = await freshContext();

  await expect(
    drain(
      handleChatTurn(ctx, [], "plan Rome", {
        stream: failingModel("I was saying"),
        tools: {},
      }),
    ),
  ).rejects.toThrow("provider exploded");

  // Not "no assistant message" — *nothing*. A stored question with no answer
  // would be replayed to the model on the next request, and duplicated if the
  // client retried.
  const stored = await getConversation(TENANT, ctx.conversationId!);
  expect(stored?.history).toEqual([]);
});

test("a turn the client abandoned leaves no trace in history", async () => {
  const ctx = await freshContext();
  const controller = new AbortController();

  const parts: MessagePart[] = [];
  for await (const part of handleChatTurn(
    ctx,
    [],
    "plan Rome",
    {
      stream: fakeModel([
        {
          text: "first",
          calls: [{ id: "c1", name: "echo", input: { q: "x" } }],
        },
        { text: "second" },
      ]),
      tools: { echo },
    },
    controller.signal,
  )) {
    parts.push(part);
    controller.abort(); // the browser tab closes after the first chunk
  }

  expect(parts.length).toBeGreaterThan(0); // it did start answering
  const stored = await getConversation(TENANT, ctx.conversationId!);
  expect(stored?.history).toEqual([]);
});

test("the next turn sees the previous one, and only once", async () => {
  const ctx = await freshContext();
  await drain(
    handleChatTurn(ctx, [], "first question", {
      stream: fakeModel([{ text: "first answer" }]),
      tools: {},
    }),
  );

  const afterTurn1 = await getConversation(TENANT, ctx.conversationId!);
  await drain(
    handleChatTurn(ctx, afterTurn1!.history, "second question", {
      stream: fakeModel([{ text: "second answer" }]),
      tools: {},
    }),
  );

  const stored = await getConversation(TENANT, ctx.conversationId!);
  expect(stored?.history.map((m) => m.role)).toEqual([
    "user",
    "assistant",
    "user",
    "assistant",
  ]);
  // The history handed to turn 2 was not re-persisted alongside turn 2.
  expect(
    stored?.history.map((m) =>
      m.parts.map((p) => (p.type === "text" ? p.text : p.type)).join(""),
    ),
  ).toEqual([
    "first question",
    "first answer",
    "second question",
    "second answer",
  ]);
});

test("a turn without a conversation to write to is refused", async () => {
  const ctx: AgentContext = { tenantId: TENANT, permissions: ["*"] };
  await expect(
    drain(handleChatTurn(ctx, [], "hi", { stream: fakeModel([]), tools: {} })),
  ).rejects.toThrow("conversationId");
});
