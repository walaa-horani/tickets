import "server-only";
import { and, eq } from "drizzle-orm";
import { withTenant } from "@/db";
import { events } from "@/db/schema";
import { getCatalog, getPlacesLeft, PAGE_SIZE, searchEventIds, type CatalogEvent } from "./catalog";
import { getOrder } from "./orders";
import { getTenantName, marketplaceTenantIds } from "./tenant";

/**
 * Public pages that show several companies together. Every read below is still one company at a time,
 * in its own withTenant, so row level security stays in force. The companies are read in parallel.
 */

export interface Listing {
  event: CatalogEvent;
  organizer: string;
  placesLeft: Map<string, number>;
}

/** Events on sale from every company. Without a query soonest first, otherwise best match first. */
export async function getListings(query: string): Promise<Listing[]> {
  const tenantIds = await marketplaceTenantIds();
  const companies = await Promise.all(tenantIds.map((tenantId) => getCompanyListings(tenantId, query)));
  const listings = query
    ? takeTurns(companies)
    : companies.flat().sort((a, b) => a.event.startsAt.getTime() - b.event.startsAt.getTime());
  return listings.slice(0, PAGE_SIZE);
}

async function getCompanyListings(tenantId: string, query: string): Promise<Listing[]> {
  const loadEvents = async () => {
    const ids = await searchEventIds(tenantId, query);
    return Promise.all([getCatalog(tenantId, ids), getPlacesLeft(tenantId, ids)]);
  };
  const [organizer, [catalog, placesLeft]] = await Promise.all([getTenantName(tenantId), loadEvents()]);
  return catalog.map((event) => ({ event, organizer, placesLeft }));
}

/** Each company's best match, then each one's second best, and so on. Scores of separate searches do not compare. */
function takeTurns<T>(lists: T[][]): T[] {
  const longest = Math.max(0, ...lists.map((list) => list.length));
  return Array.from({ length: longest }, (_, rank) => lists.flatMap((list) => list.slice(rank, rank + 1))).flat();
}

/** An event never moves to another company, so a found owner can be remembered. */
const eventOwners = new Map<string, string>();

/**
 * The company that owns an event. The browser sends only the event ID; the owner always comes from
 * the database, so a buyer cannot choose who gets paid.
 */
export async function findEventTenant(eventId: string): Promise<string | undefined> {
  const tenantIds = await marketplaceTenantIds();
  const known = eventOwners.get(eventId);
  if (known) return known;
  const owners = await Promise.all(
    tenantIds.map(async (tenantId) => {
      const rows = await withTenant(tenantId, (tx) =>
        tx.select({ id: events.id }).from(events).where(and(eq(events.tenantId, tenantId), eq(events.id, eventId))),
      );
      return rows.length > 0 ? [tenantId] : [];
    }),
  );
  const [owner, ...others] = owners.flat();
  // IDs are unique per company only. If two ever share one, refuse rather than guess.
  if (!owner || others.length > 0) return undefined;
  eventOwners.set(eventId, owner);
  return owner;
}

/** An order and the company it belongs to, or undefined. */
export async function findOrder(orderId: string) {
  const tenantIds = await marketplaceTenantIds();
  const found = await Promise.all(
    tenantIds.map(async (tenantId) => {
      const order = await getOrder(tenantId, orderId);
      return order ? [{ tenantId, order }] : [];
    }),
  );
  const [match, ...others] = found.flat();
  return others.length === 0 ? match : undefined;
}
