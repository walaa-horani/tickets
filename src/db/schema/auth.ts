import { sql } from "drizzle-orm";
import { check, foreignKey, index, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, tenantIsolation, timestamptz } from "./shared";
import { users } from "./tenancy";

/** Kept apart from `users`, so reading a user never loads the hash. Users without a row cannot sign in. */
export const userPasswords = pgTable(
  "user_passwords",
  {
    tenantId: uuid("tenant_id").notNull(),
    userId: uuid("user_id").notNull(),
    /** Made by src/lib/password.ts. Never the password itself. */
    passwordHash: text("password_hash").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "user_passwords_pkey", columns: [t.tenantId, t.userId] }),
    foreignKey({
      name: "user_passwords_user_fk",
      columns: [t.tenantId, t.userId],
      foreignColumns: [users.tenantId, users.id],
    }).onDelete("cascade"),
    check("user_passwords_hash_format", sql`${t.passwordHash} like 'scrypt$%'`),
    tenantIsolation(),
  ],
);

/** One row per signed-in browser. Deleting the row signs it out. */
export const sessions = pgTable(
  "sessions",
  {
    tenantId: uuid("tenant_id").notNull(),
    /** SHA-256 of the cookie's token, so a leaked table cannot be used to sign in. */
    tokenHash: text("token_hash").notNull(),
    userId: uuid("user_id").notNull(),
    expiresAt: timestamptz("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "sessions_pkey", columns: [t.tenantId, t.tokenHash] }),
    foreignKey({
      name: "sessions_user_fk",
      columns: [t.tenantId, t.userId],
      foreignColumns: [users.tenantId, users.id],
    }).onDelete("cascade"),
    index("sessions_user_id_idx").on(t.tenantId, t.userId),
    check("sessions_token_hash_format", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    tenantIsolation(),
  ],
);
