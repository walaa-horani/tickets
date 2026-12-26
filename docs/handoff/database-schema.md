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

## Before using it on Neon
1. **The Neon `main` branch may still hold the previous schema** (applied 2026-12-26). These migrations would collide with it. Clearing it is destructive: get approval first.
2. Run `pnpm db:migrate` with `DATABASE_MIGRATION_URL` set to the direct (non-pooled) URL of the owner role.
3. Run `ALTER ROLE app_user LOGIN PASSWORD '...'`, then put the pooled `app_user` URL in `DATABASE_URL`. Never use the owner role at runtime.

## Decisions
- One user row per tenant. The same email in two tenants is two users.
- `tenants` uses `tenant_id` as its primary key, so every table has the same column.
- Refunds do not change the order status. Void the tickets, then set `released_at` on the item.
- Prices must be above zero, so free tickets are not supported yet.

## Pending
- Proof of payment: the database does not yet tie `CONFIRMED` to a Stripe event. Add `processed_stripe_events` with the webhook.
- Creating tenants, and finding a tenant before login: `app_user` can do neither. Design a separate role with auth.
- The database does not check that an order total matches its items, or that an event is `PUBLISHED`. Checkout must.
- Payments, refunds, check-ins, QR data, CI and automated tests.

## Next step
Choose what to do with the old schema on Neon, then migrate and build Checkout on `withTenant`.
