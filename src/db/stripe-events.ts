import { and, eq, sql } from "drizzle-orm";
import { orders, payments, processedStripeEvents } from "./schema";
import type { TenantTx, WithTenant } from "./with-tenant";

export type CheckoutEventType =
  | "checkout.session.completed"
  | "checkout.session.async_payment_succeeded"
  | "checkout.session.async_payment_failed"
  | "checkout.session.expired";

export interface StripeEventRecord {
  stripeEventId: string;
  type: CheckoutEventType;
  stripeObjectId: string;
  orderId: string;
  correlationId: string;
}

/**
 * Stores a Stripe event once. Call only after verifying the webhook signature: orders can be
 * confirmed only by a stored event. Returns whether the event still has to be dispatched.
 */
export async function recordStripeEvent(withTenant: WithTenant, tenantId: string, event: StripeEventRecord) {
  return withTenant(tenantId, async (tx) => {
    await tx.insert(processedStripeEvents).values({ tenantId, ...event }).onConflictDoNothing();
    const [stored] = await tx
      .select({ dispatchedAt: processedStripeEvents.dispatchedAt })
      .from(processedStripeEvents)
      .where(eventKey(tenantId, event.stripeEventId));
    if (!stored) throw new Error("Stripe event could not be stored");
    return { needsDispatch: stored.dispatchedAt === null };
  });
}

/** The fields of the Checkout Session that decide the outcome. */
export interface CheckoutSessionState {
  paymentStatus: "paid" | "unpaid";
  paymentIntentId: string | null;
  amountTotalMinor: number;
  currency: string;
}

export type ApplyOutcome =
  | "ALREADY_PROCESSED"
  | "NO_CHANGE"
  | "CONFIRMED"
  | "FAILED"
  /** A payment was saved as REFUND_PENDING. The caller must refund it at Stripe and notify the buyer. */
  | "REFUND_REQUIRED";

/** Applies a stored event to its order. Safe to repeat, in any order and concurrently. */
export async function applyStripeEvent(
  withTenant: WithTenant,
  tenantId: string,
  stripeEventId: string,
  session: CheckoutSessionState,
): Promise<ApplyOutcome> {
  return withTenant(tenantId, async (tx) => {
    const [event] = await tx
      .select()
      .from(processedStripeEvents)
      .where(eventKey(tenantId, stripeEventId))
      .for("update");
    if (!event?.orderId) throw new Error("Stripe event is not recorded or has no order");
    if (event.processedAt) return "ALREADY_PROCESSED";

    const [order] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.tenantId, tenantId), eq(orders.id, event.orderId)))
      .for("update");
    if (!order) throw new Error("Order not found for Stripe event");

    const outcome = await transition(tx, order, event, session);
    await tx
      .update(processedStripeEvents)
      .set({ processedAt: sql`now()` })
      .where(eventKey(tenantId, stripeEventId));
    return outcome;
  });
}

async function transition(
  tx: TenantTx,
  order: typeof orders.$inferSelect,
  event: typeof processedStripeEvents.$inferSelect,
  session: CheckoutSessionState,
): Promise<ApplyOutcome> {
  switch (event.type as CheckoutEventType) {
    case "checkout.session.expired":
      return failIfPending(tx, order, "SESSION_EXPIRED");
    case "checkout.session.async_payment_failed":
      return failIfPending(tx, order, "PAYMENT_FAILED");
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      return session.paymentStatus === "paid" ? applyPayment(tx, order, event.stripeEventId, session) : "NO_CHANGE";
    default:
      throw new Error(`Unhandled Stripe event type: ${event.type}`);
  }
}

async function applyPayment(
  tx: TenantTx,
  order: typeof orders.$inferSelect,
  stripeEventId: string,
  session: CheckoutSessionState,
): Promise<ApplyOutcome> {
  if (!session.paymentIntentId) throw new Error("Paid Checkout Session has no payment intent");
  const currency = session.currency.toUpperCase();
  const refundReason = refundReasonFor(order, session.amountTotalMinor, currency);

  const [payment] = await tx
    .insert(payments)
    .values({
      tenantId: order.tenantId,
      orderId: order.id,
      stripePaymentIntentId: session.paymentIntentId,
      amountMinor: session.amountTotalMinor,
      currency,
      status: refundReason ? "REFUND_PENDING" : "SUCCEEDED",
      refundReason,
      correlationId: order.correlationId,
    })
    .onConflictDoNothing({ target: [payments.tenantId, payments.stripePaymentIntentId] })
    .returning({ id: payments.id });
  // Another event already recorded this payment and decided the order.
  if (!payment) return "NO_CHANGE";

  if (refundReason) {
    if (refundReason === "AMOUNT_MISMATCH") await failIfPending(tx, order, "AMOUNT_MISMATCH");
    return "REFUND_REQUIRED";
  }
  await tx.update(orders).set({ status: "CONFIRMED", confirmedByEventId: stripeEventId }).where(orderKey(order));
  return "CONFIRMED";
}

function refundReasonFor(order: typeof orders.$inferSelect, amountMinor: number, currency: string) {
  if (order.status === "FAILED") return "ORDER_ALREADY_FAILED";
  if (order.status === "CONFIRMED") return "DUPLICATE_PAYMENT";
  if (amountMinor !== order.totalMinor || currency !== order.currency) return "AMOUNT_MISMATCH";
  return null;
}

async function failIfPending(
  tx: TenantTx,
  order: typeof orders.$inferSelect,
  failureReason: NonNullable<(typeof orders.$inferSelect)["failureReason"]>,
): Promise<ApplyOutcome> {
  if (order.status !== "PENDING") return "NO_CHANGE";
  // A trigger releases the seats and places in the same transaction.
  await tx.update(orders).set({ status: "FAILED", failureReason }).where(orderKey(order));
  return "FAILED";
}

const orderKey = (order: { tenantId: string; id: string }) =>
  and(eq(orders.tenantId, order.tenantId), eq(orders.id, order.id));
const eventKey = (tenantId: string, stripeEventId: string) =>
  and(eq(processedStripeEvents.tenantId, tenantId), eq(processedStripeEvents.stripeEventId, stripeEventId));
