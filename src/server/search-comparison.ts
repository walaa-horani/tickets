import "server-only";
import { PAGE_SIZE, searchDatabase } from "./catalog";
import { logFailure } from "./redis/event-cache";
import { querySearchIndex } from "./redis/event-search";

/** Undefined when that search failed. */
export type Timing = { ms: number; found: number } | undefined;

/**
 * Runs the same search in Redis and in PostgreSQL and times both, one after the other so they do not
 * slow each other down. The times are what the app waits for, so they include the network.
 */
export async function compareSearch(tenantId: string, query: string): Promise<{ redis: Timing; database: Timing }> {
  const redis = () => querySearchIndex(tenantId, query, PAGE_SIZE);
  const database = () => searchDatabase(tenantId, query);
  // Not timed: the first request also opens a connection, which would be unfair to whichever needs one.
  await Promise.allSettled([redis(), database()]);
  return { redis: await time(tenantId, redis), database: await time(tenantId, database) };
}

async function time(tenantId: string, search: () => Promise<string[]>): Promise<Timing> {
  const start = performance.now();
  try {
    const ids = await search();
    return { ms: Math.round(performance.now() - start), found: ids.length };
  } catch (error) {
    logFailure("search comparison failed", tenantId, error);
    return undefined;
  }
}
