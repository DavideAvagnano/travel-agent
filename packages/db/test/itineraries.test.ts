import { test, expect } from "bun:test";
import { randomUUID } from "node:crypto";
import { insertItinerary, findItinerary } from "../src/itineraries.ts";

const TENANT_A = `test-tenant-a-${randomUUID()}`;
const TENANT_B = `test-tenant-b-${randomUUID()}`;

test("an itinerary round-trips with its items and a total ground-truth from the items", async () => {
  const items = [
    {
      type: "flight" as const,
      refId: "fl_2",
      label: "SkyBudget",
      priceCents: 7800,
    },
    {
      type: "hotel" as const,
      refId: "ht_2",
      label: "Colosseo Inn (3 nights)",
      priceCents: 18000,
    },
  ];
  const expectedTotalCents = items.reduce((sum, i) => sum + i.priceCents, 0);

  const id = await insertItinerary({
    tenantId: TENANT_A,
    destination: "Rome",
    nights: 3,
    totalCents: expectedTotalCents,
    items,
  });

  const stored = await findItinerary(TENANT_A, id);
  expect(stored?.destination).toBe("Rome");
  expect(stored?.totalCents).toBe(expectedTotalCents);
  expect(stored?.items).toHaveLength(2);
  expect(new Set(stored?.items.map((i) => i.refId))).toEqual(
    new Set(["fl_2", "ht_2"]),
  );
});

test("an itinerary is not findable by a different tenant (P-4 scoping)", async () => {
  const id = await insertItinerary({
    tenantId: TENANT_A,
    destination: "Paris",
    nights: 2,
    totalCents: 10000,
    items: [],
  });

  expect(await findItinerary(TENANT_B, id)).toBeUndefined();
});
