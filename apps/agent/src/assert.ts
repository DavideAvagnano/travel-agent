// Exhaustiveness guard for discriminated unions. Put it in a `switch`'s
// `default`: because its parameter is `never`, a newly added variant that some
// branch forgot to handle becomes a compile error here — the type checker,
// not a runtime surprise, tells you what you missed.
export function assertNever(x: never): never {
  throw new Error(`unhandled case: ${JSON.stringify(x)}`);
}
