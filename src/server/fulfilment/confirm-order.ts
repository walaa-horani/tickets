import "server-only";
import { WorkflowNonRetryableError } from "@upstash/workflow";
import { and, eq } from "drizzle-orm";
import Stripe from "stripe";
import { withTenant } from "@/db";
import { orders, tenants } from "@/db/schema";
import { stripe } from "@/server/stripe";
import { failOrder } from "./fail-order";
import { logStep, type FulfilmentPayload } from "./trigger";

/**
 * PENDING to CONFIRMED, once Stripe itself says that the right amount was paid. Returns false when
 * the money has to go back: the order had already failed, or the amount is wrong.
 */
export async function confirmOrder(payload: FulfilmentPayload): Promise<boolean> {
  const { tenantId, orderId, sessionId } = payload;
  const order = await readOrder(payload);
  const session = await stripe().checkout.sessions.retrieve(sessionId, {}, { stripeAccount: order.stripeAccountId });
  if (session.metadata?.order_id !== orderId) throw new WorkflowNonRetryableError("session belongs to another order");
  if (session.payment_status !== "paid") throw new Error(`session is ${session.payment_status}`);

  if (session.amount_total !== order.totalMinor || session.currency?.toUpperCase() !== order.currency) {
    await failOrder(tenantId, orderId, "AMOUNT_MISMATCH");
    logStep("error", "paid amount does not match the order", payload, { amount_total: session.amount_total, expected: order.totalMinor });
    return false;
  }

  const status = await withTenant(tenantId, async (tx) => {
    const row = and(eq(orders.tenantId, tenantId), eq(orders.id, orderId));
    await tx.update(orders).set({ status: "CONFIRMED" }).where(and(row, eq(orders.status, "PENDING")));
    const [current] = await tx.select({ status: orders.status }).from(orders).where(row);
    return current?.status;
  });
  const confirmed = status === "CONFIRMED";
  logStep(confirmed ? "info" : "error", confirmed ? "order confirmed" : "payment arrived after the order had failed", payload);
  return confirmed;
}

/** Returns the whole payment, including the platform fee. */
export async function refundPayment(payload: FulfilmentPayload): Promise<void> {
  const { tenantId, orderId, sessionId } = payload;
  const { stripeAccountId: stripeAccount, platformFeeMinor } = await readOrder(payload);
  const session = await stripe().checkout.sessions.retrieve(sessionId, {}, { stripeAccount });
  const paymentIntent = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!paymentIntent) throw new WorkflowNonRetryableError("paid session has no payment intent");
  try {
    const refund = await stripe().refunds.create(
      { payment_intent: paymentIntent, ...(platformFeeMinor > 0 && { refund_application_fee: true }) },
      { stripeAccount, idempotencyKey: `refund:${tenantId}:${orderId}` },
    );
    logStep("info", "payment refunded", payload, { stripe_refund_id: refund.id });
  } catch (error) {
    // Stripe forgets idempotency keys, so a late replay lands here.
    if (!(error instanceof Stripe.errors.StripeError) || error.code !== "charge_already_refunded") throw error;
    logStep("info", "payment was already refunded", payload);
  }
}

async function readOrder({ tenantId, orderId }: FulfilmentPayload) {
  const [order] = await withTenant(tenantId, (tx) =>
    tx
      .select({
        totalMinor: orders.totalMinor,
        platformFeeMinor: orders.platformFeeMinor,
        currency: orders.currency,
        stripeAccountId: tenants.stripeAccountId,
      })
      .from(orders)
      .innerJoin(tenants, eq(tenants.tenantId, orders.tenantId))
      .where(and(eq(orders.tenantId, tenantId), eq(orders.id, orderId))),
  );
  if (!order?.stripeAccountId) throw new WorkflowNonRetryableError("order or its Stripe account not found");
  return { ...order, stripeAccountId: order.stripeAccountId };
}
