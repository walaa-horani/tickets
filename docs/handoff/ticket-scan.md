# Handoff: ticket scan

Branch `feature/ticket-scan`, built on `feature/signup`. Merge the older branches first.

## Done
- `/scan`: door staff scan a ticket's QR code with the webcam or upload a picture of it, then press "Check in". The first check-in says Welcome, every later one Already used.
- OWNER, ADMIN, STAFF and SCANNER may use it. Scanners land there after login. The dashboard links to it.
- The order page shows "Used on ..." next to a used ticket. Its QR code stays visible.
- Migrations `0011_ticket_scan` and `0012_ticket_scan_guards`, applied to Neon on 2026-12-27.

## How it works
1. `src/lib/read-qr.ts` reads the code in the browser. Nothing is sent until "Check in" is pressed.
2. `checkInTicket` in `src/app/actions/scan.ts` checks the role, applies the rate limit and verifies the signature with the tenant of the session.
3. `checkIn` in `src/server/check-in.ts` runs one conditional update. It reads the ticket only afterwards, to explain the result.
4. The database also refuses to change or undo a check-in, to check in a void ticket, or to record a user of another company. Voiding a used ticket still works.

Every scan logs `ticket scanned` with tenant, user and outcome, plus ticket and correlation ID once the ticket is verified. The token is never logged.

## Decisions
- `zxing-wasm` reads the codes. Chrome on Windows has no `BarcodeDetector`, and `qr-scanner` has had no release since 2022. The library loads its decoder from a public CDN by default; `read-qr.ts` serves it from our app instead.
- The limit is 60 check-ins per user and minute, with a small Lua script instead of `@upstash/ratelimit`. When Redis is down, scanning goes on without a limit.
- A picture with several QR codes is refused, so nobody checks in the wrong ticket.
- A used ticket that is voided later shows "No longer valid", not "Already used".
- `/login` no longer explains missing access: every role has a page now, so it redirects.

## Checked
Typecheck, lint, existing tests, build. No new automated tests, by decision. By hand against Neon, with two temporary companies that were removed afterwards:
- In Chrome: owner and scanner pressing "Check in" together, a repeat, another company, a void ticket, a fake, an unrelated QR code, several codes, no code, a broken file, the rate limit, a lost session, access per role, phone width.
- 20 simultaneous check-ins of one ticket, with Redis and without: exactly one admitted each time.
- As `app_user`: another company's ticket cannot be read or updated, and a check-in cannot be undone.
- The camera with a simulated webcam.

**Not checked:** a real webcam or a phone, browsers other than Chrome, and the QR picture from a real email.

## Pending
- A scan does not look at the event: a valid ticket for any event of the company is admitted, also for another day or a cancelled event. The result shows title and date, so staff must read them. Next improvement: choose the event before scanning.
- There is no undo for a mistaken check-in, on purpose.
- If the answer is lost on the way, pressing again shows "Already used" with a time just now. The page says so.
- The camera needs https or localhost, so it does not work from a phone on `http://<ip>:3000`.
- Before production: rate limits on login and sign-up, see `signup.md`.

## Next step
Choose the event on `/scan`, then inviting staff and creating seats.
