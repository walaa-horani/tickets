import "server-only";
import { eq } from "drizzle-orm";
import { connection } from "next/server";
import { cache } from "react";
import { withTenant } from "@/db";
import { tenants } from "@/db/schema";

/**
 * Stand-in until auth exists. Every page and action gets its tenant from this file, so real
 * sessions and storefront domains replace these two functions and nothing else.
 *
 * It fails in production on purpose: there is no sign-in protecting the dashboard yet.
 */
async function devTenantId(): Promise<string> {
  await connection();
  if (process.env.NODE_ENV === "production") {
    throw new Error("Tenant resolution is not implemented: build auth before deploying");
  }
  const id = process.env.DEV_TENANT_ID;
  if (!id) throw new Error("DEV_TENANT_ID is not set. See .env.example");
  return id;
}

/** The tenant whose public pages are being visited. */
export const storefrontTenantId = cache(devTenantId);

/** The tenant of the signed-in organizer. Must also check role OWNER, ADMIN or STAFF once users can sign in. */
export const requireOrganizer = cache(devTenantId);

export const getTenantName = cache(async (tenantId: string) => {
  const [tenant] = await withTenant(tenantId, (tx) =>
    tx.select({ name: tenants.name }).from(tenants).where(eq(tenants.tenantId, tenantId)),
  );
  return tenant?.name ?? "Unknown organizer";
});
