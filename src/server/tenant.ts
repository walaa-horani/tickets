import "server-only";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { withTenant } from "@/db";
import { tenants, userRole } from "@/db/schema";
import { getSession } from "./session";

type Role = (typeof userRole.enumValues)[number];

const ORGANIZER_ROLES: Role[] = ["OWNER", "ADMIN", "STAFF"];
export const isOrganizer = (role: Role) => ORGANIZER_ROLES.includes(role);

/**
 * The tenant whose public pages, including /login, are being visited.
 *
 * Stand-in until storefront domains exist: replace this function and nothing else. It fails in
 * production on purpose, because every visitor would get the same tenant.
 */
export const storefrontTenantId = cache(async (): Promise<string> => {
  await connection();
  if (process.env.NODE_ENV === "production") {
    throw new Error("Storefront tenant resolution is not implemented: build it before deploying");
  }
  const id = process.env.DEV_TENANT_ID;
  if (!id) throw new Error("DEV_TENANT_ID is not set. See .env.example");
  return id;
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
