import "server-only";
import { s } from "@upstash/redis";
import { redis } from "./connection";
import type { CatalogEvent } from "./event-cache";
import { EVENT_SEARCH_PREFIX, eventSearchKey } from "./keys";

/** Changing the schema needs a new name: createIndex keeps an existing index as it is. */
const INDEX = "events-v1";
const MAX_TERMS = 8;
/** Shorter words match too much when a typo is allowed. */
const FUZZY_MIN_LENGTH = 4;

const schema = s.object({
  // Exact match, never tokenized: this is what separates tenants.
  tenantId: s.keyword(),
  eventId: s.keyword(),
  // Unstemmed, so a half-typed word is a prefix of the indexed word.
  title: s.string().noStem(),
  category: s.string().noStem(),
  endsAt: s.date(),
  /** Cheapest ticket. For filtering or sorting only, never shown or charged. */
  priceMinor: s.number("U64"),
  currency: s.keyword(),
});

const index = () => redis().search.index({ name: INDEX, schema });

/** Safe to repeat. Also indexes documents that already exist. */
export async function createEventIndex() {
  await redis().search.createIndex({ name: INDEX, dataType: "json", prefix: EVENT_SEARCH_PREFIX, schema, existsOk: true });
}

/** Writes the search copies of events on sale and removes the others. */
export async function writeSearchDocuments(tenantId: string, eventIds: string[], onSale: CatalogEvent[]) {
  if (eventIds.length === 0) return;
  const byId = new Map(onSale.map((event) => [event.id, event]));
  const pipeline = redis().pipeline();
  for (const eventId of eventIds) {
    const key = eventSearchKey(tenantId, eventId);
    const event = byId.get(eventId);
    const cheapest = event?.ticketTypes[0];
    if (event && cheapest) {
      pipeline.json.set(key, "$", {
        tenantId,
        eventId,
        title: event.title,
        category: event.category,
        endsAt: event.endsAt.toISOString(),
        priceMinor: cheapest.priceMinor,
        currency: cheapest.currency,
      });
    } else {
      pipeline.del(key);
    }
  }
  await pipeline.exec();
}

/** Words of a query, split roughly the way the index splits text. */
export const searchTerms = (query: string) => (query.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).slice(0, MAX_TERMS);

/**
 * Finds a tenant's events, best match first. Every word must start a word of the title or category.
 * The only way to query the index. Results can lag behind the database by a moment.
 */
export async function querySearchIndex(tenantId: string, query: string, limit: number): Promise<string[]> {
  const words = searchTerms(query).map((value) => {
    const match =
      value.length < FUZZY_MIN_LENGTH ? { $phrase: { value, prefix: true } } : { $fuzzy: { value, prefix: true } };
    return { $or: [{ title: { ...match, $boost: 2 } }, { category: match }] };
  });
  if (words.length === 0) return [];
  const results = await index().query({
    filter: { $must: [{ tenantId: { $eq: tenantId } }, { endsAt: { $gt: new Date().toISOString() } }, ...words] },
    select: { eventId: true },
    limit,
  });
  // The SDK types hide this: a missing index answers null.
  if (!(results as unknown)) throw new Error("search index does not exist, run pnpm search:index");
  return results.map((result) => result.data.eventId);
}
