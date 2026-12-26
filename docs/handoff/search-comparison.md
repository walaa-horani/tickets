# Handoff: search comparison

Branch `feature/search-comparison`, built on `feature/async-checkout` (PR #7). Merge that one first.

## Done
- With `SEARCH_COMPARISON=true`, the booking page shows how long each search takes in Redis Search and in PostgreSQL, and how many events each one finds. Off by default.

## Decisions
- Demo only: every search runs several more times. Do not turn it on in production.
- Both searches run once untimed first, so opening a connection does not count.
- Times include the network. Measured on 2026-12-26 from the development machine: Redis (Frankfurt) 45 ms, PostgreSQL (Ohio) 610 ms. PostgreSQL makes 4 round trips of about 150 ms (begin, set tenant, query, commit) and runs the query itself in about 0.1 ms. The gap is mostly distance, so it changes with where the app is hosted.

## Checked
Typecheck, lint, existing tests, build, and the running app against the real Upstash and Neon databases. Redis Search works on Upstash, including the short prefix `ja`. No new automated tests, by decision.

## Next step
Give the demo events real categories: on Neon they are all `Other`.
