import "server-only";
import { z } from "zod";
import { log } from "@/server/log";
import { redis } from "./connection";
import { eventCacheKey } from "./keys";

/** Backstop only: every change to an event invalidates its key. */
const TTL_SECONDS = 60 * 60;
/** Must outlast a page that read the database just before the change. */
const STALE_SECONDS = 30;
const STALE = "stale";

const cachedEvent = z.object({
  id: z.string(),
  title: z.string(),
  category: z.string(),
  status: z.enum(["DRAFT", "PUBLISHED", "CANCELLED"]),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
  /** Cheapest first. */
  ticketTypes: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      admission: z.enum(["SEATED", "GENERAL"]),
      priceMinor: z.number(),
      currency: z.string(),
    }),
  ),
  cachedAt: z.coerce.date(),
});
export type CatalogEvent = z.infer<typeof cachedEvent>;

/**
 * Reads events from the cache and loads the rest with `load`. Redis problems are logged and the
 * database answers instead. Display only: checkout reads prices from the database.
 */
export async function getCachedEvents(
  tenantId: string,
  eventIds: string[],
  load: (missing: string[]) => Promise<CatalogEvent[]>,
): Promise<CatalogEvent[]> {
  if (eventIds.length === 0) return [];
  const found = new Map<string, CatalogEvent>();
  let available = true;
  try {
    const values = await redis().mget<unknown[]>(eventIds.map((id) => eventCacheKey(tenantId, id)));
    for (const value of values) {
      // Missing, marked stale, or written by an older version of this code: load it again.
      const event = cachedEvent.safeParse(value).data;
      if (event) found.set(event.id, event);
    }
  } catch (error) {
    available = false;
    logFailure("event cache read failed", tenantId, error);
  }

  const missing = eventIds.filter((id) => !found.has(id));
  if (missing.length > 0) {
    const loaded = await load(missing);
    for (const event of loaded) found.set(event.id, event);
    if (available && loaded.length > 0) {
      try {
        const pipeline = redis().pipeline();
        // NX: never overwrite the stale marker with details read before the change.
        for (const event of loaded) pipeline.set(eventCacheKey(tenantId, event.id), event, { nx: true, ex: TTL_SECONDS });
        await pipeline.exec();
      } catch (error) {
        logFailure("event cache write failed", tenantId, error);
      }
    }
  }
  return eventIds.flatMap((id) => found.get(id) ?? []);
}

/**
 * Drops an event's cached details. Call after the database commit, before responding.
 *
 * It replaces the value with a short-lived marker instead of a plain DEL. After a DEL, a page that
 * read the old price just before the commit could write it back and keep it for the whole TTL.
 */
export async function invalidateEvent(tenantId: string, eventId: string): Promise<void> {
  await redis().set(eventCacheKey(tenantId, eventId), STALE, { ex: STALE_SECONDS });
}

/** SDK messages contain the whole command, so log only the error's name. */
export function logFailure(msg: string, tenantId: string, error: unknown, fields: Record<string, unknown> = {}) {
  log("error", msg, { ...fields, tenant_id: tenantId, error: error instanceof Error ? error.name : "unknown" });
}
