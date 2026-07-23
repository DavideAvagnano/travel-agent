// Seeded mock data, standing in for a flights/hotels API (ADR P1). Fixed and
// small on purpose: tests compute ground truth from these exact arrays (P-7).
//
// Prices are integer euro cents, like every amount in the system — see
// `packages/shared/src/money.ts` for why.

export type Flight = {
  id: string;
  origin: string;
  destination: string;
  airline: string;
  priceCents: number;
  departDate: string;
  durationMinutes: number;
};

export type Hotel = {
  id: string;
  city: string;
  name: string;
  pricePerNightCents: number;
  rating: number;
};

export const FLIGHTS: Flight[] = [
  {
    id: "fl_1",
    origin: "London",
    destination: "Rome",
    airline: "AlitaLine",
    priceCents: 12000,
    departDate: "2026-09-10",
    durationMinutes: 165,
  },
  {
    id: "fl_2",
    origin: "London",
    destination: "Rome",
    airline: "SkyBudget",
    priceCents: 7800,
    departDate: "2026-09-10",
    durationMinutes: 180,
  },
  {
    id: "fl_3",
    origin: "New York",
    destination: "Rome",
    airline: "TransAtlantic",
    priceCents: 54000,
    departDate: "2026-09-10",
    durationMinutes: 540,
  },
  {
    id: "fl_4",
    origin: "London",
    destination: "Paris",
    airline: "SkyBudget",
    priceCents: 6400,
    departDate: "2026-09-10",
    durationMinutes: 90,
  },
  {
    id: "fl_5",
    origin: "London",
    destination: "Barcelona",
    airline: "AlitaLine",
    priceCents: 9500,
    departDate: "2026-09-10",
    durationMinutes: 140,
  },
];

export const HOTELS: Hotel[] = [
  {
    id: "ht_1",
    city: "Rome",
    name: "Hotel Trastevere",
    pricePerNightCents: 9000,
    rating: 4.2,
  },
  {
    id: "ht_2",
    city: "Rome",
    name: "Colosseo Inn",
    pricePerNightCents: 6000,
    rating: 3.8,
  },
  {
    id: "ht_3",
    city: "Rome",
    name: "Grand Palazzo",
    pricePerNightCents: 22000,
    rating: 4.8,
  },
  {
    id: "ht_4",
    city: "Paris",
    name: "Le Marais Suites",
    pricePerNightCents: 14000,
    rating: 4.3,
  },
  {
    id: "ht_5",
    city: "Barcelona",
    name: "Casa Gotico",
    pricePerNightCents: 8500,
    rating: 4.1,
  },
];

/** Resolve catalog ids to their records, reporting any that don't exist. One
 * pass and one home for the "unknown id" contract, so a caller (build_itinerary)
 * doesn't re-implement the filter-plus-scan over these arrays. */
export function lookup<T extends { id: string }>(
  catalog: T[],
  ids: string[],
): { found: T[]; unknown: string[] } {
  const byId = new Map(catalog.map((item) => [item.id, item]));
  const found: T[] = [];
  const unknown: string[] = [];
  for (const id of ids) {
    const item = byId.get(id);
    if (item) found.push(item);
    else unknown.push(id);
  }
  return { found, unknown };
}
