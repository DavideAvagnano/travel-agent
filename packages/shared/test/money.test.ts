import { test, expect } from "bun:test";
import { formatEur } from "../src/money.ts";

test("formats a cents amount as euros without losing a cent", () => {
  expect(formatEur(7800)).toBe("€78.00");
  expect(formatEur(0)).toBe("€0.00");
  expect(formatEur(1)).toBe("€0.01");
  expect(formatEur(99)).toBe("€0.99");
});

test("a total summed in cents formats exactly, where euros would drift", () => {
  // The reason the minor unit is the stored one: three amounts that a float
  // sum in euros gets wrong (0.1 + 0.2 !== 0.3) add up exactly as integers.
  const parts = [10, 20, 5]; // €0.10 + €0.20 + €0.05
  const total = parts.reduce((a, b) => a + b, 0);
  expect(total).toBe(35);
  expect(formatEur(total)).toBe("€0.35");
});
