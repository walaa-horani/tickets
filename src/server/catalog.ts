import "server-only";
import { and, asc, eq, gt, ilike, inArray, sql } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { withTenant } from "@/db";
import { events, ticketTypes } from "@/db/schema";

const PAGE_SIZE = 24;

/** Expired by every action that changes an event or its prices. */
export const eventTag = (tenantId: string, eventId: string) => `catalog:t:${tenantId}:event:${eventId}`;

/**
 * Finds upcoming published events, soonest first. Returns IDs only.
 *
 * This is the seam for Upstash Redis Search: replace the body with a query through the tenant-scoped
 * search wrapper and keep the signature. Prices and stock never come from the index.
 */
export async function searchEventIds(tenantId: string, query: string): Promise<string[]> {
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
          query ? ilike(events.title, pattern) : undefined,
        ),
      )
      .orderBy(asc(events.startsAt), asc(events.id))
      .limit(PAGE_SIZE),
  );
  return rows.map((row) => row.id);
}

export interface CatalogEvent {
  id: string;
  title: string;
  startsAt: Date;
  ticketTypes: { id: string; name: string; admission: "SEATED" | "GENERAL"; priceMinor: number; currency: string }[];
}

/** Event details and display prices. Cached; checkout reads the price from the database again. */
export async function getCatalog(tenantId: string, eventIds: string[]) {
  "use cache";
  cacheLife("hours");
  if (eventIds.length === 0) return { cachedAt: new Date(), events: [] };
  cacheTag(...eventIds.map((id) => eventTag(tenantId, id)));

  const rows = await withTenant(tenantId, (tx) =>
    tx
      .select({
        eventId: events.id,
        title: events.title,
        startsAt: events.startsAt,
        id: ticketTypes.id,
        name: ticketTypes.name,
        admission: ticketTypes.admission,
        priceMinor: ticketTypes.priceMinor,
        currency: ticketTypes.currency,
      })
      .from(events)
      .innerJoin(ticketTypes, and(eq(ticketTypes.tenantId, events.tenantId), eq(ticketTypes.eventId, events.id)))
      .where(and(eq(events.tenantId, tenantId), inArray(events.id, eventIds)))
      .orderBy(asc(events.startsAt), asc(events.id), asc(ticketTypes.priceMinor), asc(ticketTypes.id)),
  );

  const byId = new Map<string, CatalogEvent>();
  for (const { eventId, title, startsAt, ...type } of rows) {
    const event = byId.get(eventId) ?? { id: eventId, title, startsAt, ticketTypes: [] };
    event.ticketTypes.push(type);
    byId.set(eventId, event);
  }
  return { cachedAt: new Date(), events: [...byId.values()] };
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
