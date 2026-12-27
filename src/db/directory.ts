import { sql } from "drizzle-orm";
import { runtimeDb } from "./runtime";
import type { userRole } from "./schema";

/**
 * Questions that come before the tenant is known, each answered by one narrow database function from
 * drizzle/0010_signup_guards.sql. They return IDs to pass to withTenant, never a tenant's data.
 */

/** Buyers belong to the platform, not to a company. Created by the same migration. */
export const BUYERS_TENANT_ID = "00000000-0000-7000-8000-00000000b0e5";

export interface Company {
  tenantId: string;
  name: string;
}
export interface Account {
  tenantId: string;
  userId: string;
}

const toCompany = (row: { tenant_id: string; name: string }): Company => ({ tenantId: row.tenant_id, name: row.name });
const toAccount = (row: { tenant_id: string; user_id: string }): Account => ({ tenantId: row.tenant_id, userId: row.user_id });

/** Companies with something on sale, soonest event first. */
export async function publicCompanies(limit: number): Promise<Company[]> {
  const rows = await runtimeDb().callFunction<{ tenant_id: string; name: string }>(
    sql`select tenant_id, name from public_companies(${limit}::int)`,
  );
  return rows.map(toCompany);
}

/** The company that owns an event, or undefined. */
export async function eventOwner(eventId: string): Promise<string | undefined> {
  const [row] = await runtimeDb().callFunction<{ owner: string | null }>(sql`select event_owner(${eventId}::uuid) as owner`);
  return row?.owner ?? undefined;
}

/** The company that owns an order, or undefined. */
export async function orderOwner(orderId: string): Promise<string | undefined> {
  const [row] = await runtimeDb().callFunction<{ owner: string | null }>(sql`select order_owner(${orderId}::uuid) as owner`);
  return row?.owner ?? undefined;
}

/** The companies where an account bought something. Pass the account of the session, nothing else. */
export async function buyerCompanies(buyer: Account): Promise<Company[]> {
  const rows = await runtimeDb().callFunction<{ tenant_id: string; name: string }>(
    sql`select tenant_id, name from buyer_companies(${buyer.tenantId}::uuid, ${buyer.userId}::uuid)`,
  );
  return rows.map(toCompany);
}

/** Active accounts with this email, with their password hashes. For login only. */
export async function findLogin(email: string) {
  const rows = await runtimeDb().callFunction<{
    tenant_id: string;
    user_id: string;
    role: (typeof userRole.enumValues)[number];
    password_hash: string;
  }>(sql`select tenant_id, user_id, role, password_hash from find_login(${email})`);
  return rows.map((row) => ({ ...toAccount(row), role: row.role, passwordHash: row.password_hash }));
}

/** Creates a company and its owner together. Undefined when the email already has an account. */
export async function signUpOrganizer(input: { company: string; slug: string; name: string; email: string; passwordHash: string }) {
  const [row] = await runtimeDb().callFunction<{ tenant_id: string; user_id: string }>(
    sql`select tenant_id, user_id from sign_up_organizer(${input.company}, ${input.slug}, ${input.name}, ${input.email}, ${input.passwordHash})`,
  );
  return row && toAccount(row);
}

/** Creates a buyer's account. Undefined when the email already has an account. */
export async function signUpBuyer(input: { name: string; email: string; passwordHash: string }) {
  const [row] = await runtimeDb().callFunction<{ tenant_id: string; user_id: string }>(
    sql`select tenant_id, user_id from sign_up_buyer(${input.name}, ${input.email}, ${input.passwordHash})`,
  );
  return row && toAccount(row);
}
