import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { withTenant } from "@/db";
import type { Account } from "@/db/directory";
import { events, orderItems, orders, seats, tickets } from "@/db/schema";
import { formatSeat } from "@/lib/format";

const BUYER_ORDER_LIMIT = 50;

/** One company's orders by a signed-in buyer, newest first. Pass the account of the session. */
export async function listBuyerOrders(tenantId: string, buyer: Account) {
  return withTenant(tenantId, (tx) =>
    tx
      .select({
        id: orders.id,
        status: orders.status,
        totalMinor: orders.totalMinor,
        currency: orders.currency,
        createdAt: orders.createdAt,
        eventTitle: sql<string>`min(${orderItems.eventTitle})`,
        quantity: sql<number>`sum(${orderItems.quantity})`.mapWith(Number),
        startsAt: sql<Date>`min(${events.startsAt})`.mapWith(events.startsAt),
      })
      .from(orders)
      .innerJoin(orderItems, and(eq(orderItems.tenantId, orders.tenantId), eq(orderItems.orderId, orders.id)))
      .innerJoin(events, and(eq(events.tenantId, orderItems.tenantId), eq(events.id, orderItems.eventId)))
      .where(
        and(
          eq(orders.tenantId, tenantId),
          eq(orders.buyerAccountTenantId, buyer.tenantId),
          eq(orders.buyerAccountUserId, buyer.userId),
        ),
      )
      .groupBy(orders.tenantId, orders.id)
      .orderBy(desc(orders.createdAt))
      .limit(BUYER_ORDER_LIMIT),
  );
}

/** One order with its items and issued tickets, or undefined. */
export async function getOrder(tenantId: string, orderId: string) {
  return withTenant(tenantId, async (tx) => {
    const [order] = await tx
      .select({
        id: orders.id,
        status: orders.status,
        failureReason: orders.failureReason,
        totalMinor: orders.totalMinor,
        currency: orders.currency,
        correlationId: orders.correlationId,
        expiresAt: orders.expiresAt,
      })
      .from(orders)
      .where(and(eq(orders.tenantId, tenantId), eq(orders.id, orderId)));
    if (!order) return undefined;

    const found = await tx
      .select({
        itemId: orderItems.id,
        eventTitle: orderItems.eventTitle,
        ticketTypeName: orderItems.ticketTypeName,
        quantity: orderItems.quantity,
        startsAt: events.startsAt,
        seat: { section: seats.section, rowLabel: seats.rowLabel, seatNumber: seats.seatNumber },
        ticketId: tickets.id,
        unitIndex: tickets.unitIndex,
        ticketStatus: tickets.status,
        checkedInAt: tickets.checkedInAt,
      })
      .from(orderItems)
      .innerJoin(events, and(eq(events.tenantId, orderItems.tenantId), eq(events.id, orderItems.eventId)))
      .leftJoin(
        seats,
        and(eq(seats.tenantId, orderItems.tenantId), eq(seats.eventId, orderItems.eventId), eq(seats.id, orderItems.seatId)),
      )
      .leftJoin(tickets, and(eq(tickets.tenantId, orderItems.tenantId), eq(tickets.orderItemId, orderItems.id)))
      .where(and(eq(orderItems.tenantId, tenantId), eq(orderItems.orderId, orderId)))
      .orderBy(asc(orderItems.id), asc(tickets.unitIndex));

    const rows = found.map((row) => ({ ...row, seat: row.seat ? formatSeat(row.seat) : undefined }));
    const items = [...new Map(rows.map((row) => [row.itemId, row])).values()].map(
      ({ itemId, eventTitle, ticketTypeName, seat, quantity, startsAt }) => ({ itemId, eventTitle, ticketTypeName, seat, quantity, startsAt }),
    );
    const issued = rows.flatMap((row) =>
      row.ticketId && row.unitIndex && row.ticketStatus
        ? [{ ...row, ticketId: row.ticketId, unitIndex: row.unitIndex, ticketStatus: row.ticketStatus }]
        : [],
    );
    return { ...order, items, tickets: issued };
  });
}
