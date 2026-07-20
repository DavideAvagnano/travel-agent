// Env + config, validated with Zod at import time. Fails fast. ADR D12.
// Parsed once; every other module imports the frozen `config`.

import { z } from "zod";

const DEFAULT_MODEL = "gpt-5.1";

const EnvSchema = z.object({
  OPENAI_API_KEY: z.string().min(1),
  PORT: z.coerce.number().int().positive().default(8787),
  // The single origin CORS allows — the Next dev server.
  WEB_ORIGIN: z.string().min(1).default("http://localhost:3000"),
  MODEL: z.string().min(1).default(DEFAULT_MODEL),
  LOG_LEVEL: z
    .enum(["silent", "error", "warn", "info", "debug"])
    .default("info"),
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

const env = parsed.data;

export const config = Object.freeze({
  openaiApiKey: env.OPENAI_API_KEY,
  port: env.PORT,
  webOrigin: env.WEB_ORIGIN,
  model: env.MODEL,
  logLevel: env.LOG_LEVEL,
});

export type Config = typeof config;
