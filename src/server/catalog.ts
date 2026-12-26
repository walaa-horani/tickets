import "server-only";
import { and, asc, eq, gt, ilike, inArray, or, sql } from "drizzle-orm";
import { withTenant } from "@/db";
import { events, ticketTypes } from "@/db/schema";
import { getCachedEvents, logFailure, type CatalogEvent } from "@/server/redis/event-cache";
import { querySearchIndex, searchTerms } from "@/server/redis/event-search";

export type { CatalogEvent };

const PAGE_SIZE = 24;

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

/** General admission places left, by ticket type ID. Never cached. */
export async function getPlacesLeft(tenantId: string, eventIds: string[]): Promise<Map<string, number>> {
  if (eventIds.length === 0) return new Map();
  const rows = await withTenant(tenantId, (tx) =>
    tx
      .select({ id: ticketTypes.id, left: sql<number>`${ticketTypes.capacity} - ${ticketTypes.reserved}` })
      .from(ticketTypes)
      .where(
        and(
          eq(ticketTypes.tenantId, tenantId),
          inArray(ticketTypes.eventId, eventIds),
          eq(ticketTypes.admission, "GENERAL"),
        ),
      ),
  );
  return new Map(rows.map((row) => [row.id, row.left]));
}
