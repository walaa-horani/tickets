import "server-only";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { z } from "zod";
import { withTenant } from "@/db";
import { tenants, userRole } from "@/db/schema";
import { getSession } from "./session";

type Role = (typeof userRole.enumValues)[number];

const ORGANIZER_ROLES: Role[] = ["OWNER", "ADMIN", "STAFF"];
export const isOrganizer = (role: Role) => ORGANIZER_ROLES.includes(role);

/**
 * The only company on the public pages when MARKETPLACE_TENANT_IDS is empty.
 *
 * It fails in production on purpose, because every visitor would get the same tenant.
 */
const storefrontTenantId = cache(async (): Promise<string> => {
  await connection();
  if (process.env.NODE_ENV === "production") {
    throw new Error("Storefront tenant resolution is not implemented: build it before deploying");
  }
  const id = process.env.DEV_TENANT_ID;
  if (!id) throw new Error("DEV_TENANT_ID is not set. See .env.example");
  return id;
});

/**
 * The companies that share the public pages, including /login. A fixed list for the demo, from
 * MARKETPLACE_TENANT_IDS; without it, only DEV_TENANT_ID. Never comes from the browser.
 *
 * Many companies need a public directory instead: every page asks each company in this list.
 */
export const marketplaceTenantIds = cache(async (): Promise<string[]> => {
  const fallback = await storefrontTenantId(); // Also refuses to run in production.
  const ids = (process.env.MARKETPLACE_TENANT_IDS ?? "").split(",").map((id) => id.trim().toLowerCase()).filter(Boolean);
  if (ids.length === 0) return [fallback];
  if (!z.array(z.uuid()).safeParse(ids).success) throw new Error("MARKETPLACE_TENANT_IDS must be tenant IDs separated by commas");
  return [...new Set(ids)];
});

/** The signed-in organizer's tenant. Sends everyone else to /login, which tells them why. */
export const requireOrganizer = cache(async (): Promise<string> => {
  const session = await getSession();
  if (!session || !isOrganizer(session.role)) redirect("/login");
  return session.tenantId;
});

/** Only owners and admins decide where the money goes. Undefined for other signed-in organizers. */
export const getPaymentsManager = cache(async () => {
  await requireOrganizer();
  const session = await getSession();
  return session && ["OWNER", "ADMIN"].includes(session.role) ? session : undefined;
});

export const getTenantName = cache(async (tenantId: string) => {
  const [tenant] = await withTenant(tenantId, (tx) =>
    tx.select({ name: tenants.name }).from(tenants).where(eq(tenants.tenantId, tenantId)),
  );
  return tenant?.name ?? "Unknown organizer";
});
