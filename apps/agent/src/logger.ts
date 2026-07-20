// Structured logging: one JSON object per line, on stderr. ADR D13.
// stderr on purpose — stdout is free for anything the process streams.

import { config } from "./config.ts";

export type Level = "error" | "warn" | "info" | "debug";

const RANK: Record<Level | "silent", number> = {
  silent: 0,
  error: 1,
  warn: 2,
  info: 3,
  debug: 4,
};

const threshold = RANK[config.logLevel];

export function log(
  level: Level,
  event: string,
  fields: Record<string, unknown> = {},
): void {
  if (RANK[level] > threshold) return;
  const entry = { ts: new Date().toISOString(), level, event, ...fields };
  try {
    process.stderr.write(`${JSON.stringify(entry)}\n`);
  } catch {
    /* a log line must never break the program it describes */
  }
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
