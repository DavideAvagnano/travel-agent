// Env + config, validated with Zod at import time. Fails fast. ADR D12.
// packages/db is the only place with credentials and SQL (D9), so it owns
// its own validation rather than trusting whatever app imports it.

import { z } from "zod";
import { parseEnv } from "@travel-agent/shared";

const EnvSchema = z.object({
  DATABASE_URL: z.string().min(1),
});

const env = parseEnv(EnvSchema);

export const config = Object.freeze({
  databaseUrl: env.DATABASE_URL,
});
