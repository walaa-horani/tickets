import { createTenantDb, type WithTenant } from "./with-tenant";

let tenantDb: ReturnType<typeof createTenantDb> | undefined;

/** The only way to reach tenant data. Connects on first use. */
export const withTenant: WithTenant = (tenantId, fn) => {
  if (!tenantDb) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    tenantDb = createTenantDb(url);
  }
  return tenantDb.withTenant(tenantId, fn);
};

export type { TenantTx, WithTenant } from "./with-tenant";
