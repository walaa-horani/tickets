import "server-only";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { withTenant } from "@/db";
import { publicCompanies } from "@/db/directory";
import { tenants, userRole } from "@/db/schema";
import { getSession } from "./session";

type Role = (typeof userRole.enumValues)[number];

const ORGANIZER_ROLES: Role[] = ["OWNER", "ADMIN", "STAFF"];
export const isOrganizer = (role: Role) => ORGANIZER_ROLES.includes(role);

/** Where a signed-in user belongs. */
export const homeOf = (role: Role) => (isOrganizer(role) ? "/dashboard" : role === "SCANNER" ? "/scan" : "/tickets");

/** Each company costs its own queries, so the booking page shows the ones with the soonest events. */
const MAX_COMPANIES = 24;

/** The companies on the public booking page: every one with an event on sale. */
export const getMarketplace = cache(async () => {
  await connection();
  return publicCompanies(MAX_COMPANIES);
});

/** The signed-in organizer's tenant. Sends everyone else to /login, which sends other accounts to their own home. */
export const requireOrganizer = cache(async (): Promise<string> => {
  const session = await getSession();
  if (!session || !isOrganizer(session.role)) redirect("/login");
  return session.tenantId;
});

/** The signed-in user who may check tickets in at the door: a scanner or any organizer. */
export const requireDoorStaff = cache(async () => {
  const session = await getSession();
  if (!session || !(isOrganizer(session.role) || session.role === "SCANNER")) redirect("/login");
  return session;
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
