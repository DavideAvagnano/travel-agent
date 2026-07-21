// Applies pending migrations from ./migrations. Run via `bun run db:migrate`
// (root: `bun run --filter @travel-agent/db db:migrate`) after `db:generate`.

import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db } from "./client.ts";

await migrate(db, {
  migrationsFolder: new URL("../migrations", import.meta.url).pathname,
});
console.log("migrations applied");
process.exit(0);
