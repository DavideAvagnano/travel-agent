// The client↔server contract. Both apps import from here, so the shape of what
// travels on the wire is declared once and cannot disagree between the two.
export * from "./chat.ts";
export * from "./env.ts";
export * from "./money.ts";
