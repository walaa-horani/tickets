import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { withTenant } from "@/db";
import { tenants, users } from "@/db/schema";
import { appUrl } from "./app-url";
import { stripe } from "./stripe";

export type PaymentsStatus = "not linked" | "incomplete" | "active";

async function readTenant(tenantId: string) {
  const [tenant] = await withTenant(tenantId, (tx) =>
    tx
      .select({ name: tenants.name, stripeAccountId: tenants.stripeAccountId })
      .from(tenants)
      .where(eq(tenants.tenantId, tenantId)),
  );
  if (!tenant) throw new Error("tenant not found");
  return tenant;
}

/** Asks Stripe each time, so nothing here can go stale. */
export async function getPaymentsStatus(tenantId: string): Promise<PaymentsStatus> {
  const { stripeAccountId } = await readTenant(tenantId);
  if (!stripeAccountId) return "not linked";
  const account = await stripe().v2.core.accounts.retrieve(stripeAccountId, { include: ["configuration.merchant"] });
  return account.configuration?.merchant?.capabilities?.card_payments?.status === "active" ? "active" : "incomplete";
}

export const getStripeAccountId = async (tenantId: string) => (await readTenant(tenantId)).stripeAccountId;

/** Creates the tenant's Stripe account. Repeating it returns the same account. */
export async function createStripeAccount(tenantId: string, userId: string, country: string): Promise<string> {
  const tenant = await readTenant(tenantId);
  const [user] = await withTenant(tenantId, (tx) =>
    tx.select({ email: users.email }).from(users).where(and(eq(users.tenantId, tenantId), eq(users.id, userId))),
  );
  const account = await stripe().v2.core.accounts.create(
    {
      display_name: tenant.name,
      contact_email: user?.email,
      identity: { country },
      // The tenant is the seller: it has its own Stripe dashboard, pays Stripe's fees and handles disputes.
      dashboard: "full",
      defaults: { responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
      configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
      metadata: { tenant_id: tenantId },
    },
    { idempotencyKey: `connect:${tenantId}:${country}` },
  );
  // The first account wins if two people link at once.
  await withTenant(tenantId, (tx) =>
    tx
      .update(tenants)
      .set({ stripeAccountId: account.id })
      .where(and(eq(tenants.tenantId, tenantId), isNull(tenants.stripeAccountId))),
  );
  return (await getStripeAccountId(tenantId)) ?? account.id;
}

/** A one-time address where Stripe asks the tenant for its business details. */
export async function createOnboardingUrl(stripeAccountId: string): Promise<string> {
  const back = appUrl("/dashboard/payments");
  const link = await stripe().v2.core.accountLinks.create({
    account: stripeAccountId,
    use_case: {
      type: "account_onboarding",
      account_onboarding: {
        collection_options: { fields: "eventually_due" },
        return_url: back,
        refresh_url: back,
      },
    },
  });
  return link.url;
}
