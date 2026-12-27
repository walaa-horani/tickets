import { runtimeDb } from "./runtime";
import type { WithTenant } from "./with-tenant";

/** The only way to read or change tenant data. */
export const withTenant: WithTenant = (tenantId, fn) => runtimeDb().withTenant(tenantId, fn);

export type { TenantTx, WithTenant } from "./with-tenant";
