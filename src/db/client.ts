import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

/** Internal to src/db. Everything else goes through withTenant. */
export function createClient(connectionString: string) {
  const pool = new Pool({ connectionString, max: 20 });
  // An idle connection dropped by the server must not crash the process.
  pool.on("error", (error) => {
    console.error(JSON.stringify({ level: "error", msg: "idle database connection failed", error: error.message }));
  });
  return { db: drizzle(pool, { schema }), close: () => pool.end() };
}

export type Database = ReturnType<typeof createClient>["db"];
