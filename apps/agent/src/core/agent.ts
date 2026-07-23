// The agent core. Framework-agnostic on purpose (ADR P-2): it imports no
// Hono, no HTTP, nothing about transport — only the LLM boundary (llm.ts)
// and the tool registry.
//
// P1 replaces the P0 stub with the hand-rolled loop (D6): each step asks the
// model for a tool call or a final answer; a step that requests tools runs
// them (D7) and feeds the results back for the next step; a step with no
// tool calls is the final answer, and its text has already been streamed to
// the caller as it arrived — no extra round trip needed to "finalize" it.
//
// P2 makes the loop yield structured `MessagePart`s (D5), the same shape used
// on the wire and in storage, so an assistant turn persists whole and the
// next turn sees the tools it ran. Its two collaborators — the LLM boundary
// and the tool registry — are injectable (`deps`) so the loop is testable
// offline with a fake model, no network and no real tools (D6/C1).

import type { Message, MessagePart } from "@travel-agent/shared";
import { stream, type LlmMessage, type LlmToolCall } from "../llm.ts";
import { TOOLS } from "./tools/index.ts";
import type { AnyTool } from "./tools/types.ts";
import type { AgentContext } from "./context.ts";
import { log, errorMessage } from "../logger.ts";
import { assertNever } from "../assert.ts";

const SYSTEM =
  "You are a travel concierge. Use search_flights and search_hotels to find " +
  "real options before recommending anything — never invent prices or ids. " +
  "Once you have enough options, call build_itinerary with the flight/hotel " +
  "ids you chose to compute a total, then present it to the user. You cannot " +
  "yet book or cancel anything — say so if asked.";

// Bounds cost and stops runaway tool-call cycles (D6) — the loop's analogue
// of a retry cap.
const MAX_STEPS = 6;

// The loop's two collaborators, injected so a test can drive it deterministically
// with a fake model and fake tools. Both default to the real ones.
export type AgentDeps = {
  stream: typeof stream;
  tools: Record<string, AnyTool>;
};

/** Rebuild the model's history from stored parts. An assistant turn's parts
 * (text, tool-call, tool-result) expand back into the LLM messages the loop
 * fed itself last time — this is what carries tool results into the next turn
 * instead of losing them to a flattened string. */
export function toLlmHistory(messages: Message[]): LlmMessage[] {
  const out: LlmMessage[] = [];
  for (const m of messages) {
    if (m.role === "user") {
      const text = m.parts
        .filter((p) => p.type === "text")
        .map((p) => p.text)
        .join("");
      out.push({ role: "user", content: text });
      continue;
    }
    for (const part of m.parts) {
      switch (part.type) {
        case "text":
          if (part.text) out.push({ role: "assistant", content: part.text });
          break;
        case "tool-call":
          out.push({
            role: "assistant",
            toolCalls: [
              { id: part.toolCallId, name: part.toolName, input: part.input },
            ],
          });
          break;
        case "tool-result":
          out.push({
            role: "tool",
            toolCallId: part.toolCallId,
            toolName: part.toolName,
            output: part.output,
          });
          break;
        default:
          assertNever(part);
      }
    }
  }
  return out;
}

/** Fold a streamed turn into its canonical stored form: consecutive text
 * deltas become one text part (a text run), mirroring how the client's SDK
 * coalesces deltas — so a restored turn renders identically to the live one,
 * not as one bubble per delta. Tool parts, and text separated by a tool call,
 * stay as distinct runs. Empty text runs are dropped. */
export function coalesceTextParts(parts: MessagePart[]): MessagePart[] {
  const out: MessagePart[] = [];
  for (const part of parts) {
    const prev = out[out.length - 1];
    if (part.type === "text" && prev?.type === "text") {
      out[out.length - 1] = { type: "text", text: prev.text + part.text };
    } else {
      out.push(part);
    }
  }
  return out.filter((p) => p.type !== "text" || p.text.length > 0);
}

/** One turn: given the conversation, run the tool-calling loop and stream the
 * assistant's reply, and its tool activity, as structured parts. */
export async function* runAgent(
  messages: Message[],
  ctx: AgentContext,
  deps: Partial<AgentDeps> = {},
  signal?: AbortSignal,
): AsyncIterable<MessagePart> {
  const { stream: llmStream = stream, tools = TOOLS } = deps;
  const toolSpecs = Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => [
      name,
      { description: tool.description, inputSchema: tool.args },
    ]),
  );

  const history: LlmMessage[] = toLlmHistory(messages);

  for (let step = 0; step < MAX_STEPS; step++) {
    // The client is gone — stop before spending another model call (A5).
    if (signal?.aborted) return;

    const { textStream, toolCalls } = llmStream({
      system: SYSTEM,
      messages: history,
      tools: toolSpecs,
      abortSignal: signal,
    });

    for await (const chunk of textStream) yield { type: "text", text: chunk };

    const calls = await toolCalls;
    if (calls.length === 0) {
      log("info", "agent.done", { step });
      return;
    }

    history.push({ role: "assistant", toolCalls: calls });

    for (const call of calls) {
      yield {
        type: "tool-call",
        toolCallId: call.id,
        toolName: call.name,
        input: call.input,
      };

      const output = await runToolCall(tools, call, ctx, step);

      history.push({
        role: "tool",
        toolCallId: call.id,
        toolName: call.name,
        output,
      });
      yield {
        type: "tool-result",
        toolCallId: call.id,
        toolName: call.name,
        output,
      };
    }
  }

  // Budget spent while still mid-task: instead of leaving the user with a bare
  // "[stopped]", do one final pass with tools withheld, so the model must
  // conclude in prose with what it has (A7).
  log("warn", "agent.step_budget_exceeded", { steps: MAX_STEPS });
  if (signal?.aborted) return;
  const { textStream } = llmStream({
    system: SYSTEM,
    messages: history,
    abortSignal: signal,
  });
  for await (const chunk of textStream) yield { type: "text", text: chunk };
}

/** Run a single requested tool call, resolving to its output. Every failure
 * path — unknown tool, invalid args, a throwing `run` — resolves to an error
 * output rather than throwing, so one bad call never aborts the turn: the
 * model sees the error and can recover, and the client's marker resolves. */
async function runToolCall(
  tools: Record<string, AnyTool>,
  call: LlmToolCall,
  ctx: AgentContext,
  step: number,
): Promise<Record<string, unknown>> {
  const tool = tools[call.name];
  if (!tool) {
    log("warn", "agent.unknown_tool", { step, tool: call.name });
    return { error: `unknown tool: ${call.name}` };
  }

  const parsedArgs = tool.args.safeParse(call.input);
  if (!parsedArgs.success) {
    log("warn", "agent.invalid_tool_args", {
      step,
      tool: call.name,
      issues: parsedArgs.error.issues.length,
    });
    return { error: "invalid arguments", issues: parsedArgs.error.issues };
  }

  log("info", "agent.tool_call", {
    step,
    tool: call.name,
    kind: tool.kind,
    risk: tool.risk,
    args: parsedArgs.data,
  });
  try {
    const result = await tool.run(parsedArgs.data, ctx);
    log("info", "agent.tool_result", { step, tool: call.name, result });
    return result;
  } catch (err) {
    log("error", "agent.tool_failed", {
      step,
      tool: call.name,
      error: errorMessage(err),
    });
    return { error: "tool execution failed" };
  }
}
