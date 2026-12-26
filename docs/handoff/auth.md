# Handoff: auth

Branch `feature/auth`: login and logout with email and password.

## Done
- `/login`, and a "Log out" button on the dashboard.
- `/dashboard` and its actions need a signed-in OWNER, ADMIN or STAFF. SCANNER and CUSTOMER can log in, but `/login` tells them they cannot open the dashboard.
- Tables `user_passwords` and `sessions` (migrations `0003_auth`, `0004_auth_guards`), both with forced row level security. Applied to Neon on 2026-12-26.
- `pnpm demo:seed` also creates one user per role and prints their shared password.
- Neon holds demo data: tenant "Harbour Hall", 5 events, 5 users (`owner@`, `admin@`, `staff@`, `scanner@`, `customer@example.com`). Their password is not stored in the repo.

## How it works
- `src/server/session.ts`: the cookie is `<tenantId>.<random token>`. The tenant ID only says where to look; it is trusted once that tenant has a live session for the token. The database stores a SHA-256 of the token.
- Sessions last 7 days and are not extended. The role is read on every request, so a role change or `disabled_at` applies at once.
- `src/lib/password.ts`: scrypt from Node.js. The cost is stored in each hash, so it can be raised later.
- `requireOrganizer` in `src/server/tenant.ts` returns the session's tenant. Call it in every organizer page and action.
- `app_user` can read password hashes but not write them. Grant writes together with sign-up or password reset.

## Decisions
- No auth library. Better Auth requires an email to be unique across all tenants, and here the same email can belong to two tenants.
- `/login` finds the tenant like the public pages do: `storefrontTenantId`, which reads `DEV_TENANT_ID` and throws in production.

## Checked
No automated tests, by decision. Checked once by hand:
- Local PostgreSQL 18: all migrations from empty, both seeds, and that one tenant cannot read, create or delete another's sessions or read its passwords.
- Browser against Neon: every role, wrong password, unknown email, forged cookie, logout, a copied cookie after logout, and a form submitted without a session.

## Pending
- **Before production:** limit login attempts, per tenant and email and per IP address, with Redis. Nothing slows down password guessing yet.
- Finding the tenant from the storefront domain. It needs its own database role, because `app_user` cannot look up tenants.
- Sign-up, password reset, inviting staff, and logging out all devices. A password change must delete the user's sessions.

## Next step
Stripe Checkout.
