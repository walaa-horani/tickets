# Handoff: sign-up

Branch `feature/signup`, built on `feature/marketplace`. Merge the older branches first.

## Done
- `/signup` asks "I want to buy tickets" or "I organize events". An organizer gets a new company and its dashboard, a buyer gets an account.
- `/login` works for buyers and every company. `/tickets` shows what an account bought while logged in, at every company.
- The booking page shows every company with an event on sale. `MARKETPLACE_TENANT_IDS` is gone, and the app no longer reads `DEV_TENANT_ID` (two scripts do).
- Migrations `0009_signup` and `0010_signup_guards`, applied to Neon on 2026-12-27.

## How it works
- `app_user` still cannot create tenants, write passwords or read across tenants. `src/db/directory.ts` calls a few `SECURITY DEFINER` functions, each answering one question: sign up, find a login, list public companies, name the owner of an event or order, list the companies an account bought from. Everything else goes through `withTenant`.
- Buyers are `CUSTOMER` users of one platform tenant, "Ticket buyers" (`BUYERS_TENANT_ID`). An order keeps its buyer in `buyer_account_tenant_id` and `buyer_account_user_id`, taken from the session.
- `events.id` and `orders.id` are now unique across tenants, so an ID names one owner.

## Decisions
- One account per email on the whole platform, for new accounts. Older ones may still share an email.
- New companies pay a platform fee of 2.5%, like the demo companies. It is set in `sign_up_organizer`.
- `orders.buyer_user_id` stays unused: it can only point to a user of the selling company.
- Login and sign-up throw in production until they have rate limits.

## Checked
Typecheck, lint, existing tests, build. In Chrome with three separate sessions against Neon: both kinds of sign-up, a used email, a short password, a new event on the booking page and in search, isolation between two companies, an unpaid purchase in `/tickets`, logout and login. The test data was removed. No new automated tests, by decision.

On 2026-12-27 the user also paid for two seats with a test card: both tickets were issued. One confirmation email was sent. The other was refused by Resend, whose test sender delivers only to the account's own address, so that run went through its retries into the DLQ. Of two buyers wanting one seat, the second was turned away.

**Not checked:** Stripe onboarding of a new company.

## Pending
- Before production: rate limits, email verification, password reset.
- Inviting staff, and creating seats.
- The booking page reads at most 24 companies, each with its own queries.

## Next step
Ticket scanning, see `ticket-scan.md`.
