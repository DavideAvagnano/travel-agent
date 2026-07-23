// Env + config, validated with Zod at import time. Fails fast. ADR D12.
// Parsed once; every other module imports the frozen `config`.

import { z } from "zod";
import { parseEnv } from "@travel-agent/shared";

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

const env = parseEnv(EnvSchema);

export const config = Object.freeze({
  openaiApiKey: env.OPENAI_API_KEY,
  port: env.PORT,
  webOrigin: env.WEB_ORIGIN,
  model: env.MODEL,
  logLevel: env.LOG_LEVEL,
});

export type Config = typeof config;
