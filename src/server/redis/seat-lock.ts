import "server-only";
import { redis } from "./connection";
import { logFailure } from "./event-cache";
import { seatLockKey } from "./keys";

/** Longer than CHECKOUT_MINUTES, so a lock never ends while the buyer can still pay. */
const TTL_SECONDS = 40 * 60;

/** Takes every seat or none. Taking seats again with the same owner succeeds. */
const LOCK = `
for _, key in ipairs(KEYS) do
  local owner = redis.call("GET", key)
  if owner and owner ~= ARGV[1] then return 0 end
end
for _, key in ipairs(KEYS) do redis.call("SET", key, ARGV[1], "EX", ARGV[2]) end
return 1`;

/** Deletes only the locks that still belong to the owner. */
const RELEASE = `
local released = 0
for _, key in ipairs(KEYS) do
  if redis.call("GET", key) == ARGV[1] then released = released + redis.call("DEL", key) end
end
return released`;

/**
 * Returns false when another buyer holds one of the seats. A lock only turns buyers away early: the
 * unique index on order_items decides who gets a seat, so checkout goes on when Redis is down.
 */
export async function lockSeats(tenantId: string, eventId: string, seatIds: string[], owner: string): Promise<boolean> {
  const keys = seatIds.map((seatId) => seatLockKey(tenantId, eventId, seatId));
  try {
    return (await redis().eval<[string, number], number>(LOCK, keys, [owner, TTL_SECONDS])) === 1;
  } catch (error) {
    logFailure("seat lock failed, the database decides", tenantId, error, { event_id: eventId });
    return true;
  }
}

/** Never throws: a lock that stays behind ends by itself. */
export async function releaseSeats(tenantId: string, eventId: string, seatIds: string[], owner: string): Promise<void> {
  if (seatIds.length === 0) return;
  const keys = seatIds.map((seatId) => seatLockKey(tenantId, eventId, seatId));
  try {
    await redis().eval<[string], number>(RELEASE, keys, [owner]);
  } catch (error) {
    logFailure("seat lock release failed", tenantId, error, { event_id: eventId });
  }
}
