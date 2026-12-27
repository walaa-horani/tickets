import { createTenantDb } from "./with-tenant";

let tenantDb: ReturnType<typeof createTenantDb> | undefined;

/** Internal to src/db. Connects on first use. */
export function runtimeDb() {
  if (!tenantDb) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    tenantDb = createTenantDb(url);
  }
  return tenantDb;
}
