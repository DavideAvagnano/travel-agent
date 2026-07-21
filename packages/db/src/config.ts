// Env + config, validated with Zod at import time. Fails fast. ADR D12.
// packages/db is the only place with credentials and SQL (D9), so it owns
// its own validation rather than trusting whatever app imports it.

import { z } from "zod";

const EnvSchema = z.object({
  DATABASE_URL: z.string().min(1),
});

const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
  const lines = parsed.error.issues.map(
    (i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`,
  );
  throw new Error(
    `Invalid environment. Fix your .env (see .env.example):\n${lines.join("\n")}`,
  );
}

export const config = Object.freeze({
  databaseUrl: parsed.data.DATABASE_URL,
});
