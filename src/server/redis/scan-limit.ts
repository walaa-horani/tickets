import "server-only";
import { redis } from "./connection";
import { logFailure } from "./event-cache";
import { scanLimitKey } from "./keys";

/** Far above what one person can scan at a door, far below what a script would try. */
const MAX_SCANS = 60;
const WINDOW_SECONDS = 60;

/** Counts and sets the end of the window in one step, so a counter can never stay behind without one. */
const COUNT = `
local count = redis.call("INCR", KEYS[1])
if count == 1 then redis.call("EXPIRE", KEYS[1], ARGV[1]) end
return count`;

/**
 * Returns false when this user scanned too often in the last minute. When Redis is down it returns
 * true: the door must stay open, and the database update alone prevents double use.
 */
export async function mayScan(tenantId: string, userId: string): Promise<boolean> {
  try {
    const count = await redis().eval<[number], number>(COUNT, [scanLimitKey(tenantId, userId)], [WINDOW_SECONDS]);
    return count <= MAX_SCANS;
  } catch (error) {
    logFailure("scan limit failed, scanning goes on", tenantId, error, { user_id: userId });
    return true;
  }
}
