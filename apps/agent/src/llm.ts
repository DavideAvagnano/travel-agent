// The single point of contact with the LLM provider. ADR D3.
// No other module imports the provider SDK or names a model — including the
// agent loop (core/agent.ts), which only ever calls `stream` below and never
// touches the AI SDK's message/tool-call types directly.
//
// P1 grows `stream` to support tool-calling (D6/D7): it now takes a tool
// catalog and an internal `LlmMessage[]` history (a superset of the wire
// `Message[]`, with two extra turns — the model's own tool-call request, and
// a tool's result — needed only to feed a multi-step loop back to itself).
// `embed` arrives at P6 (retrieval); `structured` waits for a need distinct
// from tool-calling, which the AI SDK's native tool schemas already cover.

import { streamText, type ModelMessage, type ToolSet } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import type { z } from "zod";
import { config } from "./config.ts";

const provider = createOpenAI({ apiKey: config.openaiApiKey });

export type LlmToolCall = { id: string; name: string; input: unknown };

export type LlmMessage =
  | { role: "user" | "assistant"; content: string }
  | { role: "assistant"; toolCalls: LlmToolCall[] }
  | { role: "tool"; toolCallId: string; toolName: string; output: unknown };

export type LlmToolSpec = { description: string; inputSchema: z.ZodType };

function toModelMessages(messages: LlmMessage[]): ModelMessage[] {
  return messages.map((m): ModelMessage => {
    if (m.role === "tool") {
      return {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: m.toolCallId,
            toolName: m.toolName,
            output: { type: "json", value: m.output as never },
          },
        ],
      };
    }
    if (m.role === "assistant" && "toolCalls" in m) {
      return {
        role: "assistant",
        content: m.toolCalls.map((c) => ({
          type: "tool-call",
          toolCallId: c.id,
          toolName: c.name,
          input: c.input,
        })),
      };
    }
    return { role: m.role, content: m.content };
  });
}

function toToolSet(tools: Record<string, LlmToolSpec>): ToolSet {
  return Object.fromEntries(
    Object.entries(tools).map(([name, t]) => [
      name,
      { description: t.description, inputSchema: t.inputSchema },
    ]),
  );
}

/**
 * Stream a reply, token by token, optionally offering tools. Backed by the AI
 * SDK. Tools are declared without `execute` — the SDK returns requested calls
 * to `toolCalls` rather than running them, so the caller (the hand-rolled
 * loop) decides whether and how each one runs (D7/D8).
 *
 * We consume `fullStream`, not `textStream`, on purpose: the plain text stream
 * ends silently on a provider error and reports it as an unhandled rejection.
 * The full stream surfaces the error as a part, so we can throw — and the
 * caller's try/catch degrades it cleanly instead of dumping a stack trace.
 */
export function stream(opts: {
  system?: string;
  messages: LlmMessage[];
  tools?: Record<string, LlmToolSpec>;
  model?: string;
  abortSignal?: AbortSignal;
}): {
  textStream: AsyncIterable<string>;
  toolCalls: Promise<LlmToolCall[]>;
} {
  const result = streamText({
    model: provider.chat(opts.model ?? config.model),
    system: opts.system,
    messages: toModelMessages(opts.messages),
    tools: opts.tools ? toToolSet(opts.tools) : undefined,
    abortSignal: opts.abortSignal,
    onError: () => {},
  });

  async function* textStream() {
    for await (const part of result.fullStream) {
      if (part.type === "text-delta") yield part.text;
      else if (part.type === "error") throw part.error;
    }
  }

  const toolCalls = result.toolCalls.then((calls) =>
    calls.map((c) => ({
      id: c.toolCallId,
      name: c.toolName,
      input: c.input,
    })),
  );
  // If the caller's `textStream` loop throws, it never reaches `await
  // toolCalls`, leaving this promise to reject unobserved (an unhandled
  // rejection). Mark it handled; a caller that does await still gets the
  // rejection (A6).
  toolCalls.catch(() => {});

  return { textStream: textStream(), toolCalls };
}
