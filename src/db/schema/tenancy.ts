import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { userRole } from "./enums";
import { createdAt, id, tenantIsolation, timestamptz } from "./shared";

export const tenants = pgTable(
  "tenants",
  {
    /** The tenant's own ID, named like the column in every other table. */
    tenantId: uuid("tenant_id").primaryKey().default(sql`uuidv7()`),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    /** Basis points: 250 is 2.5%. */
    platformFeeBps: integer("platform_fee_bps").notNull().default(0),
    /** Connected account that receives this tenant's payments. NULL until linked, then final. */
    stripeAccountId: text("stripe_account_id"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("tenants_slug_key").on(t.slug),
    // Two tenants sharing an account could act on each other's payments.
    uniqueIndex("tenants_stripe_account_id_key").on(t.stripeAccountId),
    check("tenants_slug_format", sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
    check("tenants_stripe_account_id_format", sql`${t.stripeAccountId} ~ '^acct_[A-Za-z0-9]+$'`),
    check("tenants_platform_fee_range", sql`${t.platformFeeBps} between 0 and 10000`),
    tenantIsolation(),
  ],
);

/** One row per person per tenant. The same email in two tenants is two separate users. */
export const users = pgTable(
  "users",
  {
    tenantId: uuid("tenant_id").notNull().references(() => tenants.tenantId),
    id: id(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    role: userRole("role").notNull().default("CUSTOMER"),
    disabledAt: timestamptz("disabled_at"),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "users_pkey", columns: [t.tenantId, t.id] }),
    uniqueIndex("users_email_key").on(t.tenantId, t.email),
    // Login knows only the email, not the tenant. Used by find_login.
    index("users_login_email_idx").on(t.email),
    check("users_email_lowercase", sql`${t.email} = lower(${t.email})`),
    tenantIsolation(),
  ],
);
