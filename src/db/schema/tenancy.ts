import { sql } from "drizzle-orm";
import { check, index, integer, pgPolicy, pgRole, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { membershipRole } from "./enums";
import { createdAt, currentTenantId, id, tenantIsolation, timestamptz } from "./shared";

/** Created by the first migration. */
export const appUser = pgRole("app_user").existing();
export const appSystem = pgRole("app_system").existing();

export const tenants = pgTable(
  "tenants",
  {
    id: id().primaryKey(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    stripeAccountId: text("stripe_account_id"),
    platformFeeBps: integer("platform_fee_bps").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("tenants_slug_key").on(t.slug),
    uniqueIndex("tenants_stripe_account_id_key").on(t.stripeAccountId),
    check("tenants_slug_format", sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
    check("tenants_platform_fee_range", sql`${t.platformFeeBps} between 0 and 10000`),
    pgPolicy("own_tenant", { for: "select", to: appUser, using: sql`id = ${currentTenantId}` }),
    pgPolicy("system_read", { for: "select", to: appSystem, using: sql`true` }),
  ],
);

export const users = pgTable(
  "users",
  {
    id: id().primaryKey(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("users_email_key").on(t.email),
    check("users_email_lowercase", sql`${t.email} = lower(${t.email})`),
    pgPolicy("members_of_tenant", {
      for: "select",
      to: appUser,
      using: sql`exists (select 1 from memberships m where m.user_id = users.id and m.tenant_id = ${currentTenantId})`,
    }),
    pgPolicy("system_read", { for: "select", to: appSystem, using: sql`true` }),
    pgPolicy("system_create", { for: "insert", to: appSystem, withCheck: sql`true` }),
  ],
);

export const memberships = pgTable(
  "memberships",
  {
    tenantId: uuid("tenant_id").notNull().references(() => tenants.id),
    userId: uuid("user_id").notNull().references(() => users.id),
    role: membershipRole("role").notNull(),
    disabledAt: timestamptz("disabled_at"),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "memberships_pkey", columns: [t.tenantId, t.userId] }),
    // listTenantsForUser: runs at login, before a tenant is known.
    index("memberships_user_id_idx").on(t.userId),
    tenantIsolation(),
    pgPolicy("system_read", { for: "select", to: appSystem, using: sql`true` }),
  ],
);
