import { and, eq, inArray } from "drizzle-orm";
import { InvalidOrderError, pgError, SeatTakenError, SoldOutError } from "./errors";
import { events, orderItems, orders, tenants, ticketTypes } from "./schema";
import type { WithTenant } from "./with-tenant";

/** Stripe's minimum Checkout Session lifetime is 30 minutes. Use the same `expiresAt` for the session. */
const HOLD_MINUTES = 31;

export interface OrderLine {
  eventId: string;
  ticketTypeId: string;
  /** Required for assigned seating, absent for general admission. */
  seatId?: string;
  quantity: number;
}

export interface CreateOrderInput {
  checkoutKey: string;
  correlationId: string;
  buyerEmail: string;
  buyerUserId?: string;
  lines: OrderLine[];
}

/**
 * Creates a PENDING order that holds its seats and places. Prices come from the database.
 * A repeated `checkoutKey` returns the first order with `created: false`.
 */
export async function createOrder(withTenant: WithTenant, tenantId: string, input: CreateOrderInput) {
  if (input.lines.length === 0) throw new InvalidOrderError("An order needs at least one line");
  // Every order locks inventory in the same sequence, which avoids deadlocks.
  const lines = input.lines.toSorted((a, b) => compare(lockKey(a), lockKey(b)));

  try {
    return await withTenant(tenantId, async (tx) => {
      const [tenant] = await tx
        .select({ feeBps: tenants.platformFeeBps })
        .from(tenants)
        .where(eq(tenants.id, tenantId));
      if (!tenant) throw new InvalidOrderError("Unknown tenant");

      const onSale = await tx
        .select({
          id: ticketTypes.id,
          eventId: ticketTypes.eventId,
          name: ticketTypes.name,
          priceMinor: ticketTypes.priceMinor,
          currency: ticketTypes.currency,
          eventTitle: events.title,
        })
        .from(ticketTypes)
        .innerJoin(events, and(eq(events.tenantId, ticketTypes.tenantId), eq(events.id, ticketTypes.eventId)))
        .where(
          and(
            eq(ticketTypes.tenantId, tenantId),
            inArray(ticketTypes.eventId, lines.map((line) => line.eventId)),
            inArray(ticketTypes.id, lines.map((line) => line.ticketTypeId)),
            eq(events.status, "PUBLISHED"),
          ),
        );
      const items = lines.map((line) => {
        const type = onSale.find((t) => t.id === line.ticketTypeId && t.eventId === line.eventId);
        if (!type) throw new InvalidOrderError("Ticket type is not on sale");
        return { line, type };
      });

      const currency = items[0]?.type.currency;
      if (!currency || items.some(({ type }) => type.currency !== currency)) {
        throw new InvalidOrderError("All lines must use one currency");
      }
      const totalMinor = items.reduce((sum, { line, type }) => sum + type.priceMinor * line.quantity, 0);

      const [order] = await tx
        .insert(orders)
        .values({
          tenantId,
          checkoutKey: input.checkoutKey,
          correlationId: input.correlationId,
          buyerEmail: input.buyerEmail,
          buyerUserId: input.buyerUserId,
          totalMinor,
          platformFeeMinor: Math.floor((totalMinor * tenant.feeBps) / 10_000),
          currency,
          expiresAt: new Date(Date.now() + HOLD_MINUTES * 60_000),
        })
        .onConflictDoNothing({ target: [orders.tenantId, orders.checkoutKey] })
        .returning();
      if (!order) {
        const [existing] = await tx
          .select()
          .from(orders)
          .where(and(eq(orders.tenantId, tenantId), eq(orders.checkoutKey, input.checkoutKey)));
        if (!existing) throw new Error("Order conflicted on checkout key but could not be read");
        return { order: existing, created: false };
      }

      await tx.insert(orderItems).values(
        items.map(({ line, type }) => ({
          tenantId,
          orderId: order.id,
          eventId: line.eventId,
          ticketTypeId: line.ticketTypeId,
          seatId: line.seatId,
          quantity: line.quantity,
          unitPriceMinor: type.priceMinor,
          currency,
          eventTitle: type.eventTitle,
          ticketTypeName: type.name,
        })),
      );
      return { order, created: true };
    });
  } catch (error) {
    const constraint = pgError(error)?.constraint;
    if (constraint === "order_items_active_seat_key") throw new SeatTakenError("Seat is already taken", { cause: error });
    if (constraint === "ticket_types_reserved_range") throw new SoldOutError("Not enough places left", { cause: error });
    throw error;
  }
}

const lockKey = (line: OrderLine) => `${line.eventId}:${line.ticketTypeId}:${line.seatId ?? ""}`;
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
