// Seeded mock data, standing in for a flights/hotels API (ADR P1). Fixed and
// small on purpose: tests compute ground truth from these exact arrays (P-7).

export type Flight = {
  id: string;
  origin: string;
  destination: string;
  airline: string;
  price: number;
  departDate: string;
  durationMinutes: number;
};

export type Hotel = {
  id: string;
  city: string;
  name: string;
  pricePerNight: number;
  rating: number;
};

export const FLIGHTS: Flight[] = [
  {
    id: "fl_1",
    origin: "London",
    destination: "Rome",
    airline: "AlitaLine",
    price: 120,
    departDate: "2026-09-10",
    durationMinutes: 165,
  },
  {
    id: "fl_2",
    origin: "London",
    destination: "Rome",
    airline: "SkyBudget",
    price: 78,
    departDate: "2026-09-10",
    durationMinutes: 180,
  },
  {
    id: "fl_3",
    origin: "New York",
    destination: "Rome",
    airline: "TransAtlantic",
    price: 540,
    departDate: "2026-09-10",
    durationMinutes: 540,
  },
  {
    id: "fl_4",
    origin: "London",
    destination: "Paris",
    airline: "SkyBudget",
    price: 64,
    departDate: "2026-09-10",
    durationMinutes: 90,
  },
  {
    id: "fl_5",
    origin: "London",
    destination: "Barcelona",
    airline: "AlitaLine",
    price: 95,
    departDate: "2026-09-10",
    durationMinutes: 140,
  },
];

export const HOTELS: Hotel[] = [
  {
    id: "ht_1",
    city: "Rome",
    name: "Hotel Trastevere",
    pricePerNight: 90,
    rating: 4.2,
  },
  {
    id: "ht_2",
    city: "Rome",
    name: "Colosseo Inn",
    pricePerNight: 60,
    rating: 3.8,
  },
  {
    id: "ht_3",
    city: "Rome",
    name: "Grand Palazzo",
    pricePerNight: 220,
    rating: 4.8,
  },
  {
    id: "ht_4",
    city: "Paris",
    name: "Le Marais Suites",
    pricePerNight: 140,
    rating: 4.3,
  },
  {
    id: "ht_5",
    city: "Barcelona",
    name: "Casa Gotico",
    pricePerNight: 85,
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
