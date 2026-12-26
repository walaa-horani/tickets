import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { withTenant } from "@/db";
import { events, orderItems, orders, ticketTypes } from "@/db/schema";

export const ORDER_LIMIT = 50;
const EVENT_LIMIT = 50;

/** Newest events first, each with its ticket types. */
export async function listEvents(tenantId: string) {
  return withTenant(tenantId, async (tx) => {
    const page = tx
      .select({ id: events.id })
      .from(events)
      .where(eq(events.tenantId, tenantId))
      .orderBy(desc(events.id))
      .limit(EVENT_LIMIT)
      .as("page");
    const rows = await tx
      .select({ event: eventColumns, type: typeColumns })
      .from(events)
      .innerJoin(page, eq(page.id, events.id))
      .leftJoin(ticketTypes, and(eq(ticketTypes.tenantId, events.tenantId), eq(ticketTypes.eventId, events.id)))
      .where(eq(events.tenantId, tenantId))
      .orderBy(desc(events.id), asc(ticketTypes.id));
    return groupEvents(rows);
  });
}

export async function getEvent(tenantId: string, eventId: string) {
  const rows = await withTenant(tenantId, (tx) =>
    tx
      .select({ event: eventColumns, type: typeColumns })
      .from(events)
      .leftJoin(ticketTypes, and(eq(ticketTypes.tenantId, events.tenantId), eq(ticketTypes.eventId, events.id)))
      .where(and(eq(events.tenantId, tenantId), eq(events.id, eventId)))
      .orderBy(asc(ticketTypes.id)),
  );
  return groupEvents(rows)[0];
}

const eventColumns = {
  id: events.id,
  title: events.title,
  category: events.category,
  status: events.status,
  startsAt: events.startsAt,
  endsAt: events.endsAt,
};
const typeColumns = {
  id: ticketTypes.id,
  name: ticketTypes.name,
  admission: ticketTypes.admission,
  priceMinor: ticketTypes.priceMinor,
  currency: ticketTypes.currency,
  capacity: ticketTypes.capacity,
  reserved: ticketTypes.reserved,
};

type EventRow = Pick<typeof events.$inferSelect, keyof typeof eventColumns>;
export type TicketTypeRow = Pick<typeof ticketTypes.$inferSelect, keyof typeof typeColumns>;
export type OrganizerEvent = EventRow & { ticketTypes: TicketTypeRow[] };

function groupEvents(rows: { event: EventRow; type: TicketTypeRow | null }[]): OrganizerEvent[] {
  const byId = new Map<string, OrganizerEvent>();
  for (const { event, type } of rows) {
    const entry = byId.get(event.id) ?? { ...event, ticketTypes: [] };
    if (type) entry.ticketTypes.push(type);
    byId.set(event.id, entry);
  }
  return [...byId.values()];
}

/** The newest orders, with a summary of what was bought. */
export async function listOrders(tenantId: string) {
  return withTenant(tenantId, (tx) =>
    tx
      .select({
        id: orders.id,
        buyerEmail: orders.buyerEmail,
        status: orders.status,
        totalMinor: orders.totalMinor,
        currency: orders.currency,
        correlationId: orders.correlationId,
        createdAt: orders.createdAt,
        eventTitle: sql<string | null>`min(${orderItems.eventTitle})`,
        quantity: sql<number>`coalesce(sum(${orderItems.quantity}), 0)::int`,
      })
      .from(orders)
      .leftJoin(orderItems, and(eq(orderItems.tenantId, orders.tenantId), eq(orderItems.orderId, orders.id)))
      .where(eq(orders.tenantId, tenantId))
      .groupBy(orders.tenantId, orders.id)
      // NULLS FIRST (PostgreSQL's default for DESC) matches orders_created_at_idx.
      .orderBy(desc(orders.createdAt), desc(orders.id))
      .limit(ORDER_LIMIT),
  );
}
