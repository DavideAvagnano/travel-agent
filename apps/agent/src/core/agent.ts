// The agent core. Framework-agnostic on purpose (ADR P-2): it imports no
// Hono, no HTTP, nothing about transport — only the LLM boundary (llm.ts)
// and the tool registry.
//
// P1 replaces the P0 stub with the hand-rolled loop (D6): each step asks the
// model for a tool call or a final answer; a step that requests tools runs
// them (D7) and feeds the results back for the next step; a step with no
// tool calls is the final answer, and its text has already been streamed to
// the caller as it arrived — no extra round trip needed to "finalize" it.

import type { Message } from "@travel-agent/shared";
import { stream, type LlmMessage } from "../llm.ts";
import { TOOLS } from "./tools/index.ts";
import type { AgentContext } from "./context.ts";
import { log } from "../logger.ts";

const SYSTEM =
  "You are a travel concierge. Use search_flights and search_hotels to find " +
  "real options before recommending anything — never invent prices or ids. " +
  "Once you have enough options, call build_itinerary with the flight/hotel " +
  "ids you chose to compute a total, then present it to the user. You cannot " +
  "yet book or cancel anything — say so if asked.";

// Bounds cost and stops runaway tool-call cycles (D6) — the loop's analogue
// of a retry cap.
const MAX_STEPS = 6;

const TOOL_SPECS = Object.fromEntries(
  Object.entries(TOOLS).map(([name, tool]) => [
    name,
    { description: tool.description, inputSchema: tool.args },
  ]),
);

/** One turn: given the conversation, run the tool-calling loop and stream the
 * assistant's reply as it is produced. */
export async function* runAgent(
  messages: Message[],
  ctx: AgentContext,
): AsyncIterable<string> {
  const history: LlmMessage[] = [...messages];

  for (let step = 0; step < MAX_STEPS; step++) {
    const { textStream, toolCalls } = stream({
      system: SYSTEM,
      messages: history,
      tools: TOOL_SPECS,
    });

    for await (const chunk of textStream) yield chunk;

    const calls = await toolCalls;
    if (calls.length === 0) {
      log("info", "agent.done", { step });
      return;
    }

    history.push({ role: "assistant", toolCalls: calls });

    for (const call of calls) {
      const tool = TOOLS[call.name];
      if (!tool) {
        log("warn", "agent.unknown_tool", { step, tool: call.name });
        history.push({
          role: "tool",
          toolCallId: call.id,
          toolName: call.name,
          output: { error: `unknown tool: ${call.name}` },
        });
        continue;
      }

      const parsedArgs = tool.args.safeParse(call.input);
      if (!parsedArgs.success) {
        log("warn", "agent.invalid_tool_args", {
          step,
          tool: call.name,
          issues: parsedArgs.error.issues.length,
        });
        history.push({
          role: "tool",
          toolCallId: call.id,
          toolName: call.name,
          output: {
            error: "invalid arguments",
            issues: parsedArgs.error.issues,
          },
        });
        continue;
      }

      log("info", "agent.tool_call", {
        step,
        tool: call.name,
        kind: tool.kind,
        risk: tool.risk,
        args: parsedArgs.data,
      });
      const result = await tool.run(parsedArgs.data, ctx);
      log("info", "agent.tool_result", { step, tool: call.name, result });

      history.push({
        role: "tool",
        toolCallId: call.id,
        toolName: call.name,
        output: result,
      });
    }
  }

  log("warn", "agent.step_budget_exceeded", { steps: MAX_STEPS });
  yield "\n\n[stopped after too many steps — try a simpler request]";
}
