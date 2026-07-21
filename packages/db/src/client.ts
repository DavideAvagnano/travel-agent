// The only module that opens a Postgres connection. ADR D9.

import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { config } from "./config.ts";
import * as schema from "./schema.ts";

const pool = new Pool({ connectionString: config.databaseUrl });

export const db = drizzle(pool, { schema });
