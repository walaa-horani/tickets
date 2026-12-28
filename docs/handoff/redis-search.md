# Handoff: Redis search and event cache

Branch `feature/redis-search`.

## Done
- Storefront search by title and category through Upstash Redis Search, one index with an exact-match `tenantId` in every query (`src/server/redis/event-search.ts`).
- Event details and prices cached at `tenant:<tenantId>:event:<eventId>` for one hour (`src/server/redis/event-cache.ts`). This replaces the Next.js `use cache` catalog.
- `eventChanged` in `src/server/event-sync.ts`: invalidates the cache key and updates the search copy. Every action that creates or changes an event or price awaits it after the commit.
- New column `events.category` (free text, `Other` for existing events), in the forms and on event cards. Migrations `0003` and `0004`.
- `pnpm test`: tenant isolation, invalidation, races and Redis outages, against a fake Upstash. CI picks it up.

## Set up
1. Create an Upstash Redis database. Put `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in `.env`.
2. `pnpm db:migrate`
3. `pnpm search:index <tenantId>` for each tenant with existing events. It also creates the index.

## Decisions
- Invalidation writes a 30-second `stale` marker instead of `DEL`, and the cache fills with `NX`. A page that read the old price just before a change cannot put it back.
- The key format is the one requested, an exception to `<domain>:t:<tenantId>` noted in the Redis rules.
- Redis down: pages use PostgreSQL. A failed update tells the organizer to save again.
- An empty search box lists events from PostgreSQL, soonest first. A search lists best matches first.
- The index holds only events on sale. Its price is for later filtering, never shown or charged.
- Changing the index schema needs a new index name.

## Pending
- Never run against a real Upstash database. Check first: `$phrase` with `prefix` on a single short word (`ja`), which the docs only show with several words. If Upstash rejects it, search still works through PostgreSQL and logs `event search failed`.
- Two simultaneous edits of one event can leave the older search copy until the next save. Shown details and prices are not affected.
- Creating an event while Redis is down gives no warning: `createEvent` ignores the result of `eventChanged`. The event is saved but stays out of Redis search until it is saved again or `pnpm search:index <tenantId>` runs.

## Next step
Run the set up above, then search for a two-letter prefix.
