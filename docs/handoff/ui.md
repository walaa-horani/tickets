# Handoff: UI

Branch `feature/ui`, up to date with `main` (schema and CI merged).

## Done
- `/`: event search, event cards, checkout dialog. Checkout creates a real `PENDING` order that holds its places.
- `/orders/[orderId]`: live status, correlation ID, one QR code per ticket.
- `/dashboard`: events with quick price edit, live orders. `/dashboard/events/new` and `/dashboard/events/[eventId]` create and edit.
- `pnpm demo:seed` and `pnpm demo:settle <orderId> confirm|fail`, for local databases only. `settle` stands in for Stripe and Workflow.

## Run it
1. Copy `.env.example` to `.env` and fill it in. `database-schema.md` describes the Neon URLs; `TICKET_QR_SECRET` is any 32 or more random characters.
2. Set `DEV_TENANT_ID` to an existing tenant. Neon is empty and `demo:seed` refuses non-local databases, so use a local PostgreSQL 18 for the demo: `pnpm db:migrate`, `ALTER ROLE app_user LOGIN PASSWORD '...'`, `pnpm demo:seed`.
3. `pnpm dev`. After a checkout, `pnpm demo:settle <orderId> confirm`.

`/dashboard` needs a login, see `auth.md`. `pnpm start` and deployments fail on purpose until storefront domains exist.

## Where the missing parts plug in
| Part | Replace |
|---|---|
| Storefront domains | `storefrontTenantId` in `src/server/tenant.ts`. It reads `DEV_TENANT_ID` and throws in production. |
| Redis Search | Body of `searchEventIds` in `src/server/catalog.ts`. Returns IDs only. |
| Stripe | End of `startCheckout` in `src/app/actions/checkout.ts`. |
| Expiring unpaid orders | Nothing does this yet: a `PENDING` order holds its places for good. |

## Decisions
- Catalog prices use the Next.js cache (`use cache`), tagged per tenant and event. A price change commits, then `updateTag` expires the tag. Stock is never cached. If Redis takes over this cache, delete its keys in the same place.
- Live updates re-run the page's server queries every 2 to 3 seconds. No extra endpoint.
- Times are entered and shown in UTC: events have no time zone column.
- QR token: `v1.<ticketId>.<HMAC-SHA256 of v1:tenantId:ticketId>`, signed with `TICKET_QR_SECRET`. The page derives it, so nothing is stored. The scanner and email must use the same format.
- Anyone with an order URL can see its tickets, since guests have no login.
- `pnpm typecheck` runs `next typegen` first, because route types are generated and not committed.
- ESLint uses `@next/eslint-plugin-next` directly: `eslint-config-next` depends on a plugin that does not support ESLint 10.

## Pending
- Seat picker. Seated ticket types show "Not online".
- Rate limit on checkout.
- CI does not run `pnpm build` yet.
- Automated tests, including CLAUDE.md's required ones. Search, price change, checkout, sold out, release, confirmation and event forms were checked once in a browser against a throwaway PostgreSQL 18. So was one order requested as another tenant, which was not found. Nothing was run against Neon.

## Next step
Stripe Checkout. Auth is done, see `auth.md`.
