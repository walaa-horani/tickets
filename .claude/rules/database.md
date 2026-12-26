---
paths:
  - "**/db/**"
  - "**/migrations/**"
  - "**/*.sql"
---
# Database
- Every tenant table has `tenant_id NOT NULL`. Every read, write and join filters by it.
- Enable Row Level Security as a second layer. Set tenant context per transaction; the app role must not bypass RLS.
- Unique constraints and composite indexes include `tenant_id`, in the order queries filter.
- Seats: a partial unique index on active order items (`released_at IS NULL`) prevents selling the same `(tenant_id, event_id, seat_id)` twice and lets a released seat be sold again.
- General admission: triggers maintain `ticket_types.reserved`; `CHECK (reserved <= capacity)` prevents overselling. Never write `reserved` from app code.
- Reach tenant data only through `withTenant` in `src/db`. It must connect as `app_user`: Neon's default role bypasses RLS.
- New tenant table: composite PK and FKs with `tenant_id`, `tenantIsolation()`, then `FORCE ROW LEVEL SECURITY` and grants in a custom migration.
- `ORDER BY x DESC` needs an index declared `.desc().nullsFirst()`; Drizzle defaults to `NULLS LAST`.
- Use a suitable isolation level or row locks for concurrent writes to money and inventory.
- Never call Stripe, Redis, email or other slow services inside a transaction.
- Zero-downtime migrations: add nullable -> backfill -> add constraint.
- Use enums or check constraints for fixed value sets.
- Soft delete needs a matching partial unique index.
- Snapshot point-in-time data on orders (price, fees, event title).
- No N+1. Select only needed columns. Use joins/relations over repeated queries.

## Required tests
- Tenant A cannot read or change Tenant B's data.
- Two concurrent buyers cannot both get one seat.
- Concurrent buyers cannot exceed general admission capacity.
