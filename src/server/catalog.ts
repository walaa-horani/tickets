import "server-only";
import { and, asc, count, eq, gt, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { withTenant } from "@/db";
import { events, orderItems, seats, ticketTypes } from "@/db/schema";
import { formatSeat } from "@/lib/format";
import { getCachedEvents, logFailure, type CatalogEvent } from "@/server/redis/event-cache";
import { querySearchIndex, searchTerms } from "@/server/redis/event-search";

export type { CatalogEvent };

export const PAGE_SIZE = 24;

/**
 * Finds upcoming published events. Returns IDs only: prices and stock never come from the index.
 * A query goes to Redis Search, best match first. Without one, or if Redis fails, the database
 * answers, soonest first.
 */
export async function searchEventIds(tenantId: string, query: string): Promise<string[]> {
  if (searchTerms(query).length > 0) {
    try {
      return await querySearchIndex(tenantId, query, PAGE_SIZE);
    } catch (error) {
      logFailure("event search failed, using the database", tenantId, error);
    }
  }
  return searchDatabase(tenantId, query);
}

/** Finds the exact letters anywhere in a title or category. No typo tolerance. */
export async function searchDatabase(tenantId: string, query: string): Promise<string[]> {
  const pattern = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
  const rows = await withTenant(tenantId, (tx) =>
    tx
      .select({ id: events.id })
      .from(events)
      .where(
        and(
          eq(events.tenantId, tenantId),
          eq(events.status, "PUBLISHED"),
          gt(events.endsAt, sql`now()`),
          query ? or(ilike(events.title, pattern), ilike(events.category, pattern)) : undefined,
        ),
      )
      .orderBy(asc(events.startsAt), asc(events.id))
      .limit(PAGE_SIZE),
  );
  return rows.map((row) => row.id);
}

/** Events on sale, in the order of `eventIds`. Cached; checkout reads the price from the database again. */
export async function getCatalog(tenantId: string, eventIds: string[]): Promise<CatalogEvent[]> {
  const found = await getCachedEvents(tenantId, eventIds, (missing) => loadEvents(tenantId, missing));
  // The search index can lag behind, so check again that each event is on sale.
  const now = new Date();
  return found.filter((event) => event.status === "PUBLISHED" && event.endsAt > now);
}

/** Events with at least one ticket type, from the database. */
export async function loadEvents(tenantId: string, eventIds: string[]): Promise<CatalogEvent[]> {
  if (eventIds.length === 0) return [];
  const cachedAt = new Date();
  const rows = await withTenant(tenantId, (tx) =>
    tx
      .select({
        event: {
          id: events.id,
          title: events.title,
          category: events.category,
          status: events.status,
          startsAt: events.startsAt,
          endsAt: events.endsAt,
        },
        type: {
          id: ticketTypes.id,
          name: ticketTypes.name,
          admission: ticketTypes.admission,
          priceMinor: ticketTypes.priceMinor,
          currency: ticketTypes.currency,
        },
      })
      .from(events)
      .innerJoin(ticketTypes, and(eq(ticketTypes.tenantId, events.tenantId), eq(ticketTypes.eventId, events.id)))
      .where(and(eq(events.tenantId, tenantId), inArray(events.id, eventIds)))
      .orderBy(asc(ticketTypes.priceMinor), asc(ticketTypes.id)),
  );

  const byId = new Map<string, CatalogEvent>();
  for (const { event, type } of rows) {
    const entry = byId.get(event.id) ?? { ...event, ticketTypes: [], cachedAt };
    entry.ticketTypes.push(type);
    byId.set(event.id, entry);
  }
  return [...byId.values()];
}

/** An order item that holds this seat, sold or not. */
const holdsSeat = and(
  eq(orderItems.tenantId, seats.tenantId),
  eq(orderItems.eventId, seats.eventId),
  eq(orderItems.seatId, seats.id),
  isNull(orderItems.releasedAt),
);

/** Places or seats left, by ticket type ID. Never cached. */
export async function getPlacesLeft(tenantId: string, eventIds: string[]): Promise<Map<string, number>> {
  if (eventIds.length === 0) return new Map();
  const rows = await withTenant(tenantId, async (tx) => {
    const general = await tx
      .select({ id: ticketTypes.id, left: sql<number>`${ticketTypes.capacity} - ${ticketTypes.reserved}` })
      .from(ticketTypes)
      .where(
        and(
          eq(ticketTypes.tenantId, tenantId),
          inArray(ticketTypes.eventId, eventIds),
          eq(ticketTypes.admission, "GENERAL"),
        ),
      );
    const seated = await tx
      .select({ id: seats.ticketTypeId, left: count() })
      .from(seats)
      .leftJoin(orderItems, holdsSeat)
      .where(and(eq(seats.tenantId, tenantId), inArray(seats.eventId, eventIds), isNull(orderItems.id)))
      .groupBy(seats.ticketTypeId);
    return [...general, ...seated];
  });
  return new Map(rows.map((row) => [row.id, row.left]));
}

export interface SeatRow {
  section: string;
  label: string;
  seats: { id: string; number: string; label: string; taken: boolean }[];
}

/** A seated ticket type on sale with all its seats, row by row. Never cached. */
export async function getSeatMap(tenantId: string, eventId: string, ticketTypeId: string) {
  const found = await withTenant(tenantId, async (tx) => {
    const [offer] = await tx
      .select({
        title: events.title,
        startsAt: events.startsAt,
        name: ticketTypes.name,
        priceMinor: ticketTypes.priceMinor,
        currency: ticketTypes.currency,
      })
      .from(ticketTypes)
      .innerJoin(events, and(eq(events.tenantId, ticketTypes.tenantId), eq(events.id, ticketTypes.eventId)))
      .where(
        and(
          eq(ticketTypes.tenantId, tenantId),
          eq(ticketTypes.eventId, eventId),
          eq(ticketTypes.id, ticketTypeId),
          eq(ticketTypes.admission, "SEATED"),
          eq(events.status, "PUBLISHED"),
          gt(events.endsAt, sql`now()`),
        ),
      );
    if (!offer) return undefined;
    const rows = await tx
      .select({
        id: seats.id,
        section: seats.section,
        rowLabel: seats.rowLabel,
        seatNumber: seats.seatNumber,
        taken: sql<boolean>`${orderItems.id} is not null`,
      })
      .from(seats)
      .leftJoin(orderItems, holdsSeat)
      .where(and(eq(seats.tenantId, tenantId), eq(seats.eventId, eventId), eq(seats.ticketTypeId, ticketTypeId)));
    return { offer, rows };
  });
  if (!found) return undefined;

  // Labels are text, and seat 10 belongs after seat 9.
  const { compare } = new Intl.Collator("en", { numeric: true });
  found.rows.sort(
    (a, b) => compare(a.section, b.section) || compare(a.rowLabel, b.rowLabel) || compare(a.seatNumber, b.seatNumber),
  );
  const rows: SeatRow[] = [];
  for (const seat of found.rows) {
    let row = rows.at(-1);
    if (row?.section !== seat.section || row.label !== seat.rowLabel) {
      row = { section: seat.section, label: seat.rowLabel, seats: [] };
      rows.push(row);
    }
    row.seats.push({ id: seat.id, number: seat.seatNumber, label: formatSeat(seat), taken: seat.taken });
  }
  return { ...found.offer, rows };
}
