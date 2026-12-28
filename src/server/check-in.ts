import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { withTenant } from "@/db";
import { events, orderItems, orders, seats, tickets } from "@/db/schema";
import { formatSeat } from "@/lib/format";

/**
 * Admits a ticket once. The conditional update decides: of several simultaneous scans, the database
 * lets one through and the others find the ticket already used. Undefined when the tenant has no such ticket.
 */
export async function checkIn(tenantId: string, ticketId: string, userId: string) {
  return withTenant(tenantId, async (tx) => {
    const admitted = await tx
      .update(tickets)
      .set({ checkedInAt: sql`now()`, checkedInBy: userId })
      .where(
        and(
          eq(tickets.tenantId, tenantId),
          eq(tickets.id, ticketId),
          eq(tickets.status, "VALID"),
          isNull(tickets.checkedInAt),
        ),
      )
      .returning({ id: tickets.id });

    // Read after the update, never before: this only explains what the update already decided.
    const [ticket] = await tx
      .select({
        status: tickets.status,
        checkedInAt: tickets.checkedInAt,
        eventTitle: orderItems.eventTitle,
        ticketTypeName: orderItems.ticketTypeName,
        startsAt: events.startsAt,
        seat: { section: seats.section, rowLabel: seats.rowLabel, seatNumber: seats.seatNumber },
        correlationId: orders.correlationId,
      })
      .from(tickets)
      .innerJoin(orderItems, and(eq(orderItems.tenantId, tickets.tenantId), eq(orderItems.id, tickets.orderItemId)))
      .innerJoin(orders, and(eq(orders.tenantId, orderItems.tenantId), eq(orders.id, orderItems.orderId)))
      .innerJoin(events, and(eq(events.tenantId, tickets.tenantId), eq(events.id, tickets.eventId)))
      .leftJoin(
        seats,
        and(eq(seats.tenantId, orderItems.tenantId), eq(seats.eventId, orderItems.eventId), eq(seats.id, orderItems.seatId)),
      )
      .where(and(eq(tickets.tenantId, tenantId), eq(tickets.id, ticketId)));
    if (!ticket) return undefined;

    const outcome = admitted.length > 0 ? "admitted" : ticket.status === "VOID" ? "void" : "used";
    return { ...ticket, outcome, seat: ticket.seat ? formatSeat(ticket.seat) : undefined } as const;
  });
}
