import "server-only";
import { PAGE_SIZE, searchDatabase } from "./catalog";
import { logFailure } from "./redis/event-cache";
import { querySearchIndex } from "./redis/event-search";

/** Undefined when that search failed. */
export type Timing = { ms: number; found: number } | undefined;

/**
 * Runs the same search in Redis and in PostgreSQL and times both, one after the other so they do not
 * slow each other down. Each engine searches all companies in parallel, one tenant-scoped query per
 * company. The times are what the app waits for, so they include the network.
 */
export async function compareSearch(tenantIds: string[], query: string): Promise<{ redis: Timing; database: Timing }> {
  const searchAll = async (search: (tenantId: string) => Promise<string[]>) =>
    (await Promise.all(tenantIds.map(search))).flat();
  const redis = () => searchAll((tenantId) => querySearchIndex(tenantId, query, PAGE_SIZE));
  const database = () => searchAll((tenantId) => searchDatabase(tenantId, query));
  // Not timed: the first request also opens a connection, which would be unfair to whichever needs one.
  await Promise.allSettled([redis(), database()]);
  return { redis: await time(tenantIds, redis), database: await time(tenantIds, database) };
}

async function time(tenantIds: string[], search: () => Promise<string[]>): Promise<Timing> {
  const start = performance.now();
  try {
    const ids = await search();
    return { ms: Math.round(performance.now() - start), found: ids.length };
  } catch (error) {
    logFailure("search comparison failed", tenantIds.join(","), error);
    return undefined;
  }
}
