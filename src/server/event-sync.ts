import "server-only";
import { loadEvents } from "@/server/catalog";
import { invalidateEvent, logFailure } from "@/server/redis/event-cache";
import { writeSearchDocuments } from "@/server/redis/event-search";

/** Rebuilds the search copies of events from the database. */
export async function indexEvents(tenantId: string, eventIds: string[]) {
  const events = await loadEvents(tenantId, eventIds);
  await writeSearchDocuments(tenantId, eventIds, events.filter((event) => event.status === "PUBLISHED"));
}

/**
 * Brings Redis in line with a committed change to an event or its prices. Call it after the
 * transaction and before responding. Returns false when buyers may still see the old details.
 */
export async function eventChanged(tenantId: string, eventId: string): Promise<boolean> {
  const [cache, search] = await Promise.allSettled([invalidateEvent(tenantId, eventId), indexEvents(tenantId, [eventId])]);
  if (cache.status === "rejected") {
    logFailure("event cache invalidation failed", tenantId, cache.reason, { event_id: eventId });
  }
  if (search.status === "rejected") {
    logFailure("event search update failed", tenantId, search.reason, { event_id: eventId });
  }
  return cache.status === "fulfilled" && search.status === "fulfilled";
}
