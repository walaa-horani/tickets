# Handoff: database schema

## Done
- Schema, constraints, indexes and RLS policies in `src/db/schema`. Migrations in `drizzle/`: `0000_roles`, `0001_schema` (generated), `0002_guards` (forced RLS, grants, triggers).
- `withTenant` in `src/db`: the only way to reach tenant data. It refuses a database role that bypasses RLS.
- `createOrder`, `recordStripeEvent` and `applyStripeEvent`.
- Migrations applied to the Neon `main` branch on 2026-12-26.
- Tests for tenant isolation, concurrent purchase, duplicate and out-of-order webhooks, state guards and index use.

## Running it
- `pnpm test` creates a temporary Neon branch, tests in empty databases there, and deletes the branch. It needs the Neon CLI, logged in or with `NEON_API_KEY`. Branches also expire after one hour.
- `pnpm db:migrate` uses `DATABASE_MIGRATION_URL`: the direct (non-pooled) Neon URL of the owner role.

## Before the app can use the database
1. Set a password with `ALTER ROLE app_user LOGIN PASSWORD '...'`, then put the pooled `app_user` URL in `DATABASE_URL`. Never use the owner role at runtime.
2. Do the same for `app_system` when login and the sweeper are built.

## Decisions
- Neon project `tickets` (PostgreSQL 18, us-east-2). `tickets_owner` plays the `app_owner` role from the design.
- An order is confirmed only by a stored payment event for that same order, checked by a trigger. The database cannot verify Stripe signatures, so only the webhook route may call `recordStripeEvent`, after verifying.
- `payment_intent.payment_failed` must not fail an order: the buyer can retry in the same Checkout Session.
- An item can be released only after its tickets are void.

## Pending
- Webhook route, workflows, the sweeper for stuck orders and refunds, Redis seat locks, QR signing, UI.
- Creating tenants: no runtime role may insert into `tenants` yet.
- Free tickets: prices must be above zero. Stripe reports free sessions as `no_payment_required`, which has no payment to record.
- Partial refunds: need a `refunds` table.

## Next step
Build Checkout and the Stripe webhook route on top of `createOrder` and `recordStripeEvent`.
