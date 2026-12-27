# Handoff: marketplace

**Changed later by `signup.md`:** the list of companies, the login and finding an owner now come from the database, not from `MARKETPLACE_TENANT_IDS`.

Branch `feature/marketplace`, built on `feature/login-link`. Merge `feature/async-checkout`, `feature/search-comparison` and `feature/login-link` first.

## Done
- `/` shows the events of several companies together, with "By <organizer>" on each card. Search and the search comparison cover all of them.
- Checkout, the seat picker and the order page find the company that owns the event or order. The seat and order pages name the organizer.

## Set up
Set `MARKETPLACE_TENANT_IDS` in `.env` to tenant IDs separated by commas. Empty means only `DEV_TENANT_ID`. Each company must link Stripe at `/dashboard/payments` before it can sell.

## How it works
- `marketplaceTenantIds` in `src/server/tenant.ts` reads the list. Like `storefrontTenantId`, it throws in production.
- `src/server/marketplace.ts` asks each company in its own `withTenant`, in parallel, and merges the results. Row level security is unchanged, and no query reads two tenants.
- The browser sends only an event or order ID. `findEventTenant` and `findOrder` look up the owner in the database, so a buyer cannot choose who gets paid.

## Decisions
- Approved by the user as a change to the tenancy model, for the demo.
- Search results take turns between companies by rank, because scores of separate searches do not compare.
- `/login` serves every company in the list. The session belongs to the company whose password matched. If one email and password match two companies, login is refused.

## Checked
Typecheck, lint, existing tests, build, and the running app against Neon and Upstash: listings, search, the seat page, and that checkout finds the owner. No new automated tests, by decision.

On 2026-12-27 Riverside Theatre was linked to an existing Stripe test account, "acme studio", for the demo. An order through the app reached the payment page; closing it unpaid ran the webhook and workflow, which failed the order and released the ticket.

Both owners were logged in at the same time in the running app: each dashboard listed only its own events, and neither could open the other company's event by its link.

**Not checked:** a completed payment, and the email. Harbour Hall has not finished Stripe onboarding.

## Pending
- Many companies need a public directory of events. Now every page asks every company in the list.

## Next step
Set `RESEND_API_KEY`, then buy a Riverside ticket with a Stripe test card.
