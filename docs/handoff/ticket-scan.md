# Handoff: ticket scan (next feature, not started)

Let an organizer's staff scan a ticket's QR code and admit it once. A second scan must say it is already used.

The user saw this plan, including the migration and a QR-reading library, and asked to have it built in a new session. They are recording a YouTube tutorial, so the result must be easy to show in two browser windows.

## Before you start
1. Read `CLAUDE.md`, `.claude/rules/*.md` and `docs/handoff/signup.md`.
2. Check that `feature/signup` is committed and pushed. If it is not, ask the user: they commit and push themselves.
3. Create `feature/ticket-scan` from `feature/signup`. `main` still lacks checkout, the marketplace and sign-up, unless they were merged since.

## What exists
- **QR content:** `v1.<ticketId>.<signature>`, made by `signTicket` in `src/server/qr-token.ts`. The signature is an HMAC over `v1:<tenantId>:<ticketId>`. The order page and the email both use it.
- **No scanner:** nothing verifies a token, there is no page, and `tickets` has no check-in column. Its status is only `VALID` or `VOID`.
- **Access:** the `SCANNER` role exists but has no page. `homeOf` in `src/server/tenant.ts` sends it to `/login`, which says so. `requireOrganizer` lets in OWNER, ADMIN and STAFF only.
- **Permissions:** `app_user` may update only `tickets.status`.

## What to build
**Database**, in one generated and one custom migration, after `0010`:
- `tickets.checked_in_at`, and who did it: `checked_in_by` with a foreign key on `(tenant_id, checked_in_by)` to `users`.
- `GRANT UPDATE` on those two columns to `app_user`, and a rule in `guard_ticket` that a check-in cannot be changed or undone. It must still allow voiding.

**Server:**
- `verifyTicket` next to `signTicket`. Compare signatures with `timingSafeEqual`, and use the tenant of the session, never one from the browser. Another company's ticket then fails like a fake one.
- Check in with one conditional update: `WHERE tenant_id = ? AND id = ? AND status = 'VALID' AND checked_in_at IS NULL`. If no row changes, read the ticket to find out why. Do not read first and update after: two scanners would both pass.
- Allow OWNER, ADMIN, STAFF and SCANNER, checked inside the action.
- Rate limit per tenant and user, as `redis.md` says. Build the key in `src/server/redis/keys.ts`. `@upstash/ratelimit` is not installed. Decide what happens when Redis is down: the database update is what prevents double use.
- Log every scan with `tenant_id`, the ticket ID and the order's correlation ID. Never log the token.

**Page `/scan`:**

| Scan | Result |
|---|---|
| First | Welcome, with event, ticket type and seat |
| Again | Already used, with the time of the first check-in |
| Void ticket | No longer valid |
| Fake, or another company's | Not valid, without saying which |

- Two ways to scan: the webcam, and uploading a picture of the QR code. The upload matters most for the video, because two windows may not be able to share one webcam.
- A picked code waits for a "Check in" button, so both windows can press it at the same moment.
- Send SCANNER to `/scan` in `homeOf`, update the message on `/login` and `HOME_LABEL` in `src/app/page.tsx`, and link the page from the dashboard.
- Choose the QR-reading library with Context7. Check that it works in Chrome on Windows, where the built-in `BarcodeDetector` may be missing. `qrcode` and `qrcode.react` only create codes.
- Consider showing "Used" on the order page too.

## Try it
- `pnpm dev`, then `/login`. One login page serves every company. Emails and passwords of the demo users are in `.env` under `DEMO_A_*` (Harbour Hall) and `DEMO_B_*` (Riverside Theatre). Riverside's are `owner@`, `admin@`, `staff@` and `scanner@riverside.example.com`.
- Riverside has two valid tickets for "The Lighthouse Keeper": Circle row A, seats 1 and 4. **The user needs unused tickets for the recording**, so buy your own for testing or remove your check-in afterwards, and say which tickets you used.
- To buy one: Riverside is the only company that can take payments. Card `4242 4242 4242 4242`. `stripe listen` must be running, see `async-checkout.md`.

The demo to support:
1. Riverside's owner and scanner in two browsers, same QR code, "Check in" at the same time: one Welcome, one Already used.
2. The same code as Harbour Hall: Not valid.

## Must hold
- Of several simultaneous scans of one ticket, exactly one succeeds, also without Redis.
- A company cannot check in or learn anything about another company's ticket.
- Tickets already sold keep working: do not change the token format or `TICKET_QR_SECRET`.

## Working with this user
- No automated test files, by decision. Check by hand, in the browser too, and report what was not checked.
- Rehearse a migration on Neon inside a transaction that is rolled back, then apply it with `pnpm db:migrate`.
- Next.js keeps earlier pages mounted but hidden. In browser checks, look up visible elements only.
- Explain results simply, with steps they can follow and a line to say on camera.
- When done, replace this file with the real handoff.
