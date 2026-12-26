# Handoff: database schema

## Done
- 8 tables in `src/db/schema`: `tenants`, `users`, `events`, `ticket_types`, `seats`, `orders`, `order_items`, `tickets`. Each has `tenant_id`, forced row level security, and indexes that start with `tenant_id` (except the unique `tenants.slug`).
- Migrations in `drizzle/`: `0000_roles` (the `app_user` role), `0001_schema` (generated), `0002_guards` (forced RLS, privileges, triggers).
- `withTenant` in `src/db`: the way to reach tenant data. It refuses a database role that bypasses RLS.

## Rules the database enforces
- Orders start as `PENDING` and move once, to `CONFIRMED` or `FAILED`. Both are final. Triggers set `confirmed_at` and `failed_at`.
- `correlation_id` is required, unique per tenant, and cannot change.
- A failed order releases its seats and places in the same transaction.
- A seat has one active order item. General admission cannot exceed `capacity`. Never write `reserved` from app code.
- Tickets need a `CONFIRMED` order, one per purchased unit. `VOID` is final.

## Checked
There are **no automated tests**, by decision: testing will be manual once the UI exists. Until then, CLAUDE.md's required tests (tenant isolation, seat race, capacity) are open.

Checked once by hand on a throwaway PostgreSQL 18 server: typecheck, lint, no schema drift, migrations on an empty database, tenant isolation on all tables, 8 buyers racing for 1 seat, 15 buyers for 5 places, and the order and ticket rules above.

## Neon
- Project `tickets` (PostgreSQL 18, us-east-2), database `tickets`. All 3 migrations were applied on 2026-12-26. Later migrations and demo data: see `auth.md`. The earlier project with the old schema was deleted.
- `DATABASE_URL`: pooled, logs in as `app_user`. `DATABASE_MIGRATION_URL`: direct, logs in as the owner `tickets_owner`. Never use the owner at runtime.
- Both are in the local `.env`, which Git ignores. Run later migrations with `pnpm db:migrate`.

## Decisions
- One user row per tenant. The same email in two tenants is two users.
- `tenants` uses `tenant_id` as its primary key, so every table has the same column.
- Refunds do not change the order status. Void the tickets, then set `released_at` on the item.
- Prices must be above zero, so free tickets are not supported yet.

## Pending
- Proof of payment: the database does not yet tie `CONFIRMED` to a Stripe event. Add `processed_stripe_events` with the webhook.
- Creating tenants, and finding a tenant from its domain: `app_user` can do neither. Design a separate role for it.
- The database does not check that an order total matches its items, or that an event is `PUBLISHED`. Checkout must.
- Payments, refunds, check-ins, QR data, CI and automated tests.

## Next step
Stripe Checkout on `withTenant`. The UI and auth are done, see `ui.md` and `auth.md`.
