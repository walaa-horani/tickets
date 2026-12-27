"use server";

import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import { z } from "zod";
import { pgError } from "@/db/errors";
import { appUrl } from "@/server/app-url";
import { failOrder } from "@/server/fulfilment/fail-order";
import { log } from "@/server/log";
import { findEventTenant } from "@/server/marketplace";
import { placeOrder, saveCheckoutSession } from "@/server/place-order";
import { lockSeats, releaseSeats } from "@/server/redis/seat-lock";
import { getSession } from "@/server/session";
import { createCheckoutSession } from "@/server/stripe";

const MAX_TICKETS = 10;
const SEAT_TAKEN = "Someone else just took one of these seats. Choose another.";

const input = z.object({
  eventId: z.uuid().toLowerCase(),
  ticketTypeId: z.uuid().toLowerCase(),
  want: z.union([
    z.object({
      seatIds: z
        .array(z.uuid().toLowerCase())
        .min(1)
        .max(MAX_TICKETS)
        .refine((ids) => new Set(ids).size === ids.length),
    }),
    z.object({ quantity: z.number().int().min(1).max(MAX_TICKETS) }),
  ]),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  checkoutKey: z.uuid().toLowerCase(),
});

export type CheckoutInput = z.input<typeof input>;
export type CheckoutResult = { url: string } | { error: string };

/**
 * Locks the seats, creates a PENDING order and returns the address of Stripe's payment page.
 * Nothing is confirmed here: that waits for Stripe's webhook. Repeating a checkoutKey is safe.
 */
export async function startCheckout(raw: CheckoutInput): Promise<CheckoutResult> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { error: "Check your email address and tickets." };
  const { eventId, want, checkoutKey } = parsed.data;
  // The organizer who gets paid is looked up here, never sent by the browser.
  const [tenantId, buyer] = await Promise.all([findEventTenant(eventId), getSession()]);
  if (!tenantId) return { error: "This ticket is no longer on sale." };
  const seatIds = "seatIds" in want ? want.seatIds : [];
  const correlationId: string = randomUUID();
  const trace = { tenant_id: tenantId, correlation_id: correlationId };

  if (seatIds.length > 0 && !(await lockSeats(tenantId, eventId, seatIds, checkoutKey))) {
    log("info", "seats already locked", { ...trace, event_id: eventId });
    return { error: SEAT_TAKEN };
  }

  let placed;
  try {
    placed = await placeOrder(tenantId, { ...parsed.data, buyer, correlationId });
  } catch (error) {
    const cause = pgError(error);
    // The transaction was rejected, so nobody needs these locks. After a lost connection the order may exist.
    if (cause?.constraint) await releaseSeats(tenantId, eventId, seatIds, checkoutKey);
    if (cause?.constraint === "order_items_active_seat_key") return { error: SEAT_TAKEN };
    if (cause?.constraint === "ticket_types_reserved_range") {
      return { error: "Not enough tickets left. Try a smaller number." };
    }
    log("error", "checkout failed", { ...trace, code: cause?.code });
    return { error: "Checkout did not go through. Nothing was charged. Try again." };
  }
  if ("error" in placed) {
    await releaseSeats(tenantId, eventId, seatIds, checkoutKey);
    return placed;
  }

  const { order, repeated } = placed;
  // A repeat keeps the correlation ID of the first attempt.
  trace.correlation_id = order.correlationId;
  log("info", "order placed", { ...trace, order_id: order.id, repeated });
  const orderPage = appUrl(`/orders/${order.id}`);
  if (order.status !== "PENDING") return { url: orderPage };

  try {
    const session = await createCheckoutSession(order);
    if (!session.url) throw new Error("Stripe returned no payment page");
    await saveCheckoutSession(tenantId, order.id, session.id);
    log("info", "checkout session created", { ...trace, order_id: order.id, stripe_session_id: session.id });
    return { url: session.url };
  } catch (error) {
    const stripeError = error instanceof Stripe.errors.StripeError ? error : undefined;
    log("error", "checkout session failed", {
      ...trace,
      order_id: order.id,
      code: stripeError?.code ?? stripeError?.type,
      stripe_request_id: stripeError?.requestId,
    });
    // 409: another request is opening the same checkout right now. Leave the order to it.
    if (stripeError?.statusCode === 409) return { error: "The payment page is still opening. Try again." };
    await failOrder(tenantId, order.id, "CHECKOUT_NOT_CREATED");
    return { url: orderPage };
  }
}
