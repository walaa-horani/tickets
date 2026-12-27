import "server-only";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { withTenant } from "@/db";
import type { Account } from "@/db/directory";
import { events, orderItems, orders, seats, tenants, ticketTypes } from "@/db/schema";
import type { PayableOrder } from "./stripe";

/** Stripe needs at least 30 minutes, counted from when it receives the request. */
export const CHECKOUT_MINUTES = 35;

interface OrderRequest {
  eventId: string;
  ticketTypeId: string;
  /** Seats of a seated ticket type, or a number of general admission places. */
  want: { seatIds: string[] } | { quantity: number };
  email: string;
  /** From the session. Undefined for a guest. */
  buyer: Account | undefined;
  checkoutKey: string;
  correlationId: string;
}

type Placed = { error: string } | { order: PayableOrder & { status: "PENDING" | "CONFIRMED" | "FAILED" }; repeated: boolean };

/**
 * Creates a PENDING order that holds its seats or places, in one transaction. Repeating a checkoutKey
 * returns the first order. Losing a seat or place to another buyer violates a constraint and throws.
 */
export async function placeOrder(tenantId: string, request: OrderRequest): Promise<Placed> {
  const { eventId, ticketTypeId, want, email, buyer, checkoutKey, correlationId } = request;
  const seated = "seatIds" in want;

  return withTenant(tenantId, async (tx) => {
    // The price always comes from the database, never from the page or the cache.
    const [offer] = await tx
      .select({
        title: events.title,
        typeName: ticketTypes.name,
        priceMinor: ticketTypes.priceMinor,
        currency: ticketTypes.currency,
        feeBps: tenants.platformFeeBps,
        stripeAccountId: tenants.stripeAccountId,
      })
      .from(ticketTypes)
      .innerJoin(events, and(eq(events.tenantId, ticketTypes.tenantId), eq(events.id, ticketTypes.eventId)))
      .innerJoin(tenants, eq(tenants.tenantId, ticketTypes.tenantId))
      .where(
        and(
          eq(ticketTypes.tenantId, tenantId),
          eq(ticketTypes.eventId, eventId),
          eq(ticketTypes.id, ticketTypeId),
          eq(ticketTypes.admission, seated ? "SEATED" : "GENERAL"),
          eq(events.status, "PUBLISHED"),
          gt(events.endsAt, sql`now()`),
        ),
      );
    if (!offer) return { error: "This ticket is no longer on sale." };
    const { stripeAccountId } = offer;
    if (!stripeAccountId) return { error: "This organizer cannot take payments yet." };

    if (seated) {
      const found = await tx
        .select({ id: seats.id })
        .from(seats)
        .where(
          and(
            eq(seats.tenantId, tenantId),
            eq(seats.eventId, eventId),
            eq(seats.ticketTypeId, ticketTypeId),
            inArray(seats.id, want.seatIds),
          ),
        );
      if (found.length !== want.seatIds.length) return { error: "These seats do not exist. Reload the page." };
    }

    const totalMinor = offer.priceMinor * (seated ? want.seatIds.length : want.quantity);
    const [created] = await tx
      .insert(orders)
      .values({
        tenantId,
        buyerEmail: email,
        buyerAccountTenantId: buyer?.tenantId,
        buyerAccountUserId: buyer?.userId,
        totalMinor,
        platformFeeMinor: Math.round((totalMinor * offer.feeBps) / 10_000),
        currency: offer.currency,
        correlationId,
        checkoutKey,
        expiresAt: sql`now() + make_interval(mins => ${CHECKOUT_MINUTES})`,
      })
      .onConflictDoNothing({ target: [orders.tenantId, orders.checkoutKey] })
      .returning({ id: orders.id });

    if (created) {
      const item = {
        tenantId,
        orderId: created.id,
        eventId,
        ticketTypeId,
        unitPriceMinor: offer.priceMinor,
        currency: offer.currency,
        eventTitle: offer.title,
        ticketTypeName: offer.typeName,
      };
      // Sorted like release_failed_order does it, so two buyers cannot deadlock.
      await tx
        .insert(orderItems)
        .values(seated ? want.seatIds.toSorted().map((seatId) => ({ ...item, seatId, quantity: 1 })) : [{ ...item, quantity: want.quantity }]);
    }

    // Also for a new order: a repeat must send Stripe exactly the same values.
    const [stored] = await tx
      .select({
        id: orders.id,
        status: orders.status,
        correlationId: orders.correlationId,
        buyerEmail: orders.buyerEmail,
        expiresAt: orders.expiresAt,
        currency: orders.currency,
        totalMinor: orders.totalMinor,
        platformFeeMinor: orders.platformFeeMinor,
        name: sql<string>`min(${orderItems.eventTitle} || ', ' || ${orderItems.ticketTypeName})`,
        unitPriceMinor: sql<number>`min(${orderItems.unitPriceMinor})`.mapWith(Number),
        quantity: sql<number>`sum(${orderItems.quantity})`.mapWith(Number),
      })
      .from(orders)
      .innerJoin(orderItems, and(eq(orderItems.tenantId, orders.tenantId), eq(orderItems.orderId, orders.id)))
      .where(and(eq(orders.tenantId, tenantId), eq(orders.checkoutKey, checkoutKey)))
      .groupBy(orders.tenantId, orders.id);
    if (!stored) throw new Error("order was not stored");
    return { order: { ...stored, tenantId, stripeAccountId }, repeated: !created };
  });
}

/** Remembers which payment page belongs to the order. */
export async function saveCheckoutSession(tenantId: string, orderId: string, stripeCheckoutSessionId: string) {
  await withTenant(tenantId, (tx) =>
    tx
      .update(orders)
      .set({ stripeCheckoutSessionId })
      .where(and(eq(orders.tenantId, tenantId), eq(orders.id, orderId))),
  );
}
