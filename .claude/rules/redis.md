---
paths:
  - "**/redis/**"
  - "**/cache/**"
  - "**/search/**"
  - "**/scan/**"
---
# Upstash Redis

## Keys
- Build keys only through one helper that requires `tenantId`. No inline key strings.
- Format: `<domain>:t:<tenantId>:<...>`, e.g. `lock:t:<tenantId>:event:<eventId>:seat:<seatId>`.
- Exception: cached event details use `tenant:<tenantId>:event:<eventId>`.
- Temporary keys (locks, limits, cache, idempotency) always have a TTL.

## Seat locking
- Acquire atomically (`SET NX` with TTL). Multiple seats: one Lua script, all or nothing.
- Release only if the caller still owns the lock (atomic compare and delete).
- Lock TTL must outlive the Checkout Session expiry.
- A lock is a reservation, not proof of sale. The DB constraint decides.

## QR scans
- Rate limit per tenant and device/staff user.
- Check in with one conditional DB update (`... WHERE tenant_id = ? AND id = ? AND checked_in_at IS NULL`). A second scan returns "already used".

## QR idempotency
- Key on tenant + order item + unit. Redis avoids repeat work; the DB unique constraint guarantees it.

## Cache
- On price change: commit to DB, then invalidate affected keys before responding (`eventChanged`). A short stale marker, not `DEL`, so a slow reader cannot restore the old price. TTL is only a backstop.

## Redis Search
- Every indexed document has an exact-match (non-tokenized) `tenantId` field.
- Every query filters by it, through one wrapper. No direct index queries.
- Index prefix must match the key format, e.g. `search:events:` + `t:<tenantId>:<eventId>`.
- Indexing is asynchronous. Do not use search for stock, price or payment decisions.
