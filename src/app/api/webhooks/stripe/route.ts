import { and, eq, sql } from "drizzle-orm";
import type Stripe from "stripe";
import { z } from "zod";
import { withTenant } from "@/db";
import { orders, stripeEvents, tenants } from "@/db/schema";
import { triggerFulfilment, type FulfilmentPayload } from "@/server/fulfilment/trigger";
import { log } from "@/server/log";
import { stripe } from "@/server/stripe";

const ourMetadata = z.object({ tenant_id: z.uuid(), order_id: z.uuid(), correlation_id: z.uuid() });

/** Verifies an event, records it and starts the workflow. The work itself happens there. */
export async function POST(request: Request): Promise<Response> {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET is not set");
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(await request.text(), request.headers.get("stripe-signature") ?? "", secret);
  } catch {
    log("error", "stripe webhook rejected: bad signature", { tenant_id: "unknown" });
    return new Response("Bad signature", { status: 400 });
  }

  const checkout = readCheckout(event);
  // Tenants own their Stripe accounts, so their other sales arrive here too.
  const metadata = ourMetadata.safeParse(checkout?.session.metadata).data;
  if (!checkout || !metadata) return new Response("Ignored");

  const tenantId = metadata.tenant_id;
  const payload: FulfilmentPayload = {
    orderId: metadata.order_id,
    tenantId,
    correlationId: metadata.correlation_id,
    sessionId: checkout.session.id,
    outcome: checkout.outcome,
  };
  const trace = {
    tenant_id: tenantId,
    correlation_id: payload.correlationId,
    order_id: payload.orderId,
    stripe_event_id: event.id,
    stripe_event_type: event.type,
  };

  const state = await withTenant(tenantId, async (tx) => {
    // The signature proves that Stripe sent this, not who wrote the metadata: a tenant can put another
    // tenant's IDs on a session of its own. Only the account that belongs to the named tenant counts.
    const [owned] = await tx
      .select({ id: orders.id })
      .from(orders)
      .innerJoin(tenants, eq(tenants.tenantId, orders.tenantId))
      .where(
        and(
          eq(orders.tenantId, tenantId),
          eq(orders.id, payload.orderId),
          eq(orders.correlationId, payload.correlationId),
          eq(tenants.stripeAccountId, event.account ?? ""),
        ),
      );
    if (!owned) return "foreign";
    await tx
      .insert(stripeEvents)
      .values({ tenantId, eventId: event.id, type: event.type, orderId: payload.orderId })
      .onConflictDoNothing();
    const [stored] = await tx
      .select({ dispatchedAt: stripeEvents.dispatchedAt })
      .from(stripeEvents)
      .where(and(eq(stripeEvents.tenantId, tenantId), eq(stripeEvents.eventId, event.id)));
    return stored?.dispatchedAt ? "dispatched" : "new";
  });
  if (state === "foreign") {
    log("error", "stripe event ignored: account and order do not match", { ...trace, stripe_account_id: event.account });
    return new Response("Ignored");
  }
  if (state === "dispatched") {
    log("info", "stripe event repeated", trace);
    return new Response("Already received");
  }

  try {
    const workflowRunId = await triggerFulfilment(event.id, payload);
    await withTenant(tenantId, (tx) =>
      tx
        .update(stripeEvents)
        .set({ workflowRunId, dispatchedAt: sql`now()` })
        .where(and(eq(stripeEvents.tenantId, tenantId), eq(stripeEvents.eventId, event.id))),
    );
    log("info", "workflow triggered", { ...trace, workflow_run_id: workflowRunId, outcome: payload.outcome });
    return new Response("Received");
  } catch (error) {
    // Stripe sends the event again later. Should this run have started after all, its steps are safe to repeat.
    log("error", "workflow trigger failed", { ...trace, reason: error instanceof Error ? error.message : "unknown" });
    return new Response("Try again", { status: 500 });
  }
}

/** What an event means for its order. Undefined when there is nothing to do. */
function readCheckout(event: Stripe.Event): { session: Stripe.Checkout.Session; outcome: FulfilmentPayload["outcome"] } | undefined {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object;
      // Slow payment methods complete first and are paid later, in an event of their own.
      return session.payment_status === "paid" ? { session, outcome: "paid" } : undefined;
    }
    case "checkout.session.async_payment_failed":
      return { session: event.data.object, outcome: "payment_failed" };
    case "checkout.session.expired":
      return { session: event.data.object, outcome: "expired" };
    default:
      return undefined;
  }
}
