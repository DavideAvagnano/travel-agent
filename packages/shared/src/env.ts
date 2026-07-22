// Fail-fast env parsing (ADR D12), shared so every server validates the same
// way and formats the same error. Each package still declares its *own* schema
// — this helper only owns the parse-or-throw ritual, not what a given service
// requires.

import type { z } from "zod";

/** Parse `source` (defaults to `process.env`) against `schema`, or throw a
 * single readable error listing every offending variable. Call it at import
 * time so a misconfigured process dies before it serves a request. */
export function parseEnv<T extends z.ZodType>(
  schema: T,
  source: unknown = process.env,
): z.infer<T> {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map(
      (i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`,
    );
    throw new Error(
      `Invalid environment. Fix your .env (see .env.example):\n${lines.join("\n")}`,
    );
  }
  return parsed.data;
}
