"use server";

import { randomUUID } from "node:crypto";
import { and, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { withTenant } from "@/db";
import { pgError } from "@/db/errors";
import { events, orderItems, orders, tenants, ticketTypes } from "@/db/schema";
import { log } from "@/server/log";
import { storefrontTenantId } from "@/server/tenant";

const HOLD_MINUTES = 30;

const input = z.object({
  eventId: z.uuid(),
  ticketTypeId: z.uuid(),
  quantity: z.coerce.number().int().min(1).max(10),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  checkoutKey: z.uuid(),
});

export type CheckoutResult = { orderId: string } | { error: string };

/**
 * Creates a PENDING order that holds its places. Repeating a checkoutKey returns the same order.
 *
 * Next step: create the Stripe Checkout Session after the transaction, with tenant_id and
 * correlation_id in its metadata, and return its URL instead.
 */
export async function startCheckout(raw: z.input<typeof input>): Promise<CheckoutResult> {
  const tenantId = await storefrontTenantId();
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { error: "Check your email address and number of tickets." };
  const { eventId, ticketTypeId, quantity, email, checkoutKey } = parsed.data;
  const correlationId = randomUUID();

  try {
    const result = await withTenant(tenantId, async (tx) => {
      // The price always comes from the database, never from the page or the cache.
      const [offer] = await tx
        .select({
          title: events.title,
          typeName: ticketTypes.name,
          priceMinor: ticketTypes.priceMinor,
          currency: ticketTypes.currency,
          feeBps: tenants.platformFeeBps,
        })
        .from(ticketTypes)
        .innerJoin(events, and(eq(events.tenantId, ticketTypes.tenantId), eq(events.id, ticketTypes.eventId)))
        .innerJoin(tenants, eq(tenants.tenantId, ticketTypes.tenantId))
        .where(
          and(
            eq(ticketTypes.tenantId, tenantId),
            eq(ticketTypes.eventId, eventId),
            eq(ticketTypes.id, ticketTypeId),
            eq(ticketTypes.admission, "GENERAL"),
            eq(events.status, "PUBLISHED"),
            gt(events.endsAt, sql`now()`),
          ),
        );
      if (!offer) return undefined;

      const totalMinor = offer.priceMinor * quantity;
      const [created] = await tx
        .insert(orders)
        .values({
          tenantId,
          buyerEmail: email,
          totalMinor,
          platformFeeMinor: Math.round((totalMinor * offer.feeBps) / 10_000),
          currency: offer.currency,
          correlationId,
          checkoutKey,
          expiresAt: sql`now() + make_interval(mins => ${HOLD_MINUTES})`,
        })
        .onConflictDoNothing({ target: [orders.tenantId, orders.checkoutKey] })
        .returning({ id: orders.id });

      if (!created) {
        const [existing] = await tx
          .select({ id: orders.id, correlationId: orders.correlationId })
          .from(orders)
          .where(and(eq(orders.tenantId, tenantId), eq(orders.checkoutKey, checkoutKey)));
        return existing && { ...existing, repeated: true };
      }

      await tx.insert(orderItems).values({
        tenantId,
        orderId: created.id,
        eventId,
        ticketTypeId,
        quantity,
        unitPriceMinor: offer.priceMinor,
        currency: offer.currency,
        eventTitle: offer.title,
        ticketTypeName: offer.typeName,
      });
      return { id: created.id, correlationId, repeated: false };
    });

    if (!result) return { error: "This ticket is no longer on sale." };
    log("info", "checkout started", {
      tenant_id: tenantId,
      correlation_id: result.correlationId,
      order_id: result.id,
      repeated: result.repeated,
    });
    return { orderId: result.id };
  } catch (error) {
    const cause = pgError(error);
    if (cause?.constraint === "ticket_types_reserved_range") {
      return { error: "Not enough tickets left. Try a smaller number." };
    }
    log("error", "checkout failed", { tenant_id: tenantId, correlation_id: correlationId, code: cause?.code });
    return { error: "Checkout did not go through. Nothing was charged. Try again." };
  }
}
