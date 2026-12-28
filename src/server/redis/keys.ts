/** Every Redis key is built here, so none can miss its tenant. */
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function id(value: string): string {
  if (!uuid.test(value)) throw new Error("Redis keys need lowercase UUIDs");
  return value;
}

export const EVENT_SEARCH_PREFIX = "search:events:";

/** Cached event details and prices. */
export const eventCacheKey = (tenantId: string, eventId: string) => `tenant:${id(tenantId)}:event:${id(eventId)}`;

/** Search copy of an event. Must start with the index prefix. */
export const eventSearchKey = (tenantId: string, eventId: string) =>
  `${EVENT_SEARCH_PREFIX}t:${id(tenantId)}:${id(eventId)}`;

/** Held while a buyer checks out. The value is that attempt's checkoutKey. */
export const seatLockKey = (tenantId: string, eventId: string, seatId: string) =>
  `lock:t:${id(tenantId)}:event:${id(eventId)}:seat:${id(seatId)}`;

/** Counts one staff member's check-ins in the current minute. */
export const scanLimitKey = (tenantId: string, userId: string) => `limit:t:${id(tenantId)}:scan:user:${id(userId)}`;
