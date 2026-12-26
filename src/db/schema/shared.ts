import { sql } from "drizzle-orm";
import { bigint, char, pgPolicy, timestamp, uuid } from "drizzle-orm/pg-core";

/** The tenant set by withTenant for this transaction. NULL when unset, which matches no rows. */
export const currentTenantId = sql.raw(`nullif(current_setting('app.tenant_id', true), '')::uuid`);

export const id = () => uuid("id").notNull().default(sql`uuidv7()`);
export const createdAt = () => timestamptz("created_at").notNull().defaultNow();
export const timestamptz = (name: string) => timestamp(name, { withTimezone: true });
/** Integer minor units (cents). Never a float. */
export const money = (name: string) => bigint(name, { mode: "number" });
export const currency = () => char("currency", { length: 3 }).notNull();

/** Applies to every role, so a role added later is isolated by default. */
export const tenantIsolation = () =>
  pgPolicy("tenant_isolation", {
    for: "all",
    to: "public",
    using: sql`tenant_id = ${currentTenantId}`,
    withCheck: sql`tenant_id = ${currentTenantId}`,
  });
