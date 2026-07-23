// One money convention for the whole system: **every monetary amount is an
// integer number of euro cents**, and every field carrying one says so in its
// name (`priceCents`, `totalCents`). There is no second unit anywhere — not in
// the seed data, not in a tool's arguments, not in a database column.
//
// Why the minor unit: floats cannot represent 0.1 exactly, so summing prices
// in euros drifts, and a total that disagrees with its parts by a cent is a
// bug that surfaces as a support ticket, not as a failing test. Integers are
// exact. Why now, before P3: P3 is where a booking must "charge once even if
// retried" (D8) and where every mutation gets an audit entry recording its
// amount. Choosing the unit after there are stored amounts and an audit trail
// to reinterpret is a migration with real consequences; choosing it while the
// only amounts are seed data is free.
//
// Why the `Cents` suffix rather than a branded type or a Money class: the name
// is checked by the reader at every use site, costs nothing at runtime, and
// survives crossing into JSON, the database, and a model's tool arguments —
// all places a wrapper type would be erased anyway.

export const CURRENCY = "EUR" as const;

/** Render an amount for humans (and for the model to quote back verbatim, so
 * it never has to divide by 100 itself and get it wrong). */
export function formatEur(cents: number): string {
  return new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency: CURRENCY,
  }).format(cents / 100);
}
