// D7: a tool is a named function with a validated-args schema and a declared
// kind/risk. This is our own shape, independent of the AI SDK's tool format —
// the loop (core/agent.ts) translates it into what the LLM boundary needs. The
// risk grade does nothing at P1 (everything is "safe"); it exists now so P3
// can add a pause-for-confirmation check without changing every tool.

import type { z } from "zod";
import type { AgentContext } from "../context.ts";

export type ToolResult = Record<string, unknown>;

export type Tool<Args = unknown> = {
  name: string;
  description: string;
  args: z.ZodType<Args>;
  kind: "read" | "write";
  risk: "safe" | "confirm";
  run: (args: Args, ctx: AgentContext) => Promise<ToolResult>;
};

// A registry holds tools with different `Args` types side by side; `any`
// is the deliberate escape from that mismatch, not an oversight — each tool
// still validates its own args against its own schema before `run` executes.
export type AnyTool = Tool<any>;

// Define a tool with `run`'s args inferred straight from its Zod schema — no
// need to repeat `Tool<z.infer<typeof args>>` at each definition, and no `any`
// at the definition site. The cast bridges Zod's schema-type variance; the
// call-site inference is the point.
export function defineTool<A extends z.ZodType>(t: {
  name: string;
  description: string;
  args: A;
  kind: Tool["kind"];
  risk: Tool["risk"];
  run: (args: z.infer<A>, ctx: AgentContext) => Promise<ToolResult>;
}): Tool<z.infer<A>> {
  return t as Tool<z.infer<A>>;
}
