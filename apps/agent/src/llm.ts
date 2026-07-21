// The single point of contact with the LLM provider. ADR D3.
// No other module imports the provider SDK or names a model.
//
// P0 needs only `stream`. The other two verbs of the D3 boundary (`embed`,
// `structured`) arrive with the phases that need them — `structured` at P1
// (tool calls), `embed` at P6 (retrieval) — each with its own config.

import { streamText, type ModelMessage } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import type { Message } from "@travel-agent/shared";
import { config } from "./config.ts";

const provider = createOpenAI({ apiKey: config.openaiApiKey });

/**
 * Stream a free-text answer, token by token. Backed by the AI SDK.
 *
 * We consume `fullStream`, not `textStream`, on purpose: the plain text stream
 * ends silently on a provider error and reports it as an unhandled rejection.
 * The full stream surfaces the error as a part, so we can throw — and the
 * caller's try/catch degrades it cleanly instead of dumping a stack trace.
 */
export async function* stream(opts: {
  system?: string;
  messages: Message[];
  model?: string;
}): AsyncIterable<string> {
  const { fullStream } = streamText({
    model: provider.chat(opts.model ?? config.model),
    system: opts.system,
    messages: opts.messages as ModelMessage[],
    // Without this the SDK prints the error to the console itself. We surface
    // it through the stream instead (below), so suppress the default.
    onError: () => {},
  });

  for await (const part of fullStream) {
    if (part.type === "text-delta") yield part.text;
    else if (part.type === "error") throw part.error;
  }
}
