# Multi-Tenant Event & Ticketing SaaS

Stack: Next.js (App Router), TypeScript (strict), PostgreSQL (Neon, Drizzle), Stripe, Upstash Redis, Upstash Workflow.
Agents run in parallel inside Upstash Box.

## Non-negotiables
1. **Tenant isolation:** every DB query and Redis key is scoped by `tenant_id`. Resolve it server-side (session or verified Stripe metadata), never from client input.
2. **No slow work in requests:** Stripe webhook processing, QR generation and emails run in Upstash Workflow, with exponential backoff and a DLQ.
3. **Idempotency:** any webhook, step or job may run twice. A repeat must not double charge, issue or send.
4. **Traceability:** one `x-correlation-id` follows Checkout -> Stripe -> Workflow -> QR -> Email and appears in every log line.
5. **Latest APIs:** before using any library API, verify it with Context7 MCP. Do not code from memory. If Context7 is unavailable, say so.
6. **Secrets:** environment variables only. Never hardcode, log or commit them. Keep `.env.example` current with names only. Never put a secret in `NEXT_PUBLIC_*`.
7. **Source of truth:** PostgreSQL. Redis holds locks, limits, cache and search copies.

## Read before editing
| Area | Rule file |
|---|---|
| Schema, queries, migrations | `.claude/rules/database.md` |
| Checkout, webhooks, workflows, QR, email, logging | `.claude/rules/async.md` |
| Redis: locks, limits, cache, search | `.claude/rules/redis.md` |
| Pages, components, route handlers | `.claude/rules/nextjs.md` |

## Parallel agents
- Every feature gets its own Git branch from `main`: `feature/<short-name>`. Never build on `main`. The user commits and pushes; wait for that before starting the next feature.
- One agent, one task, one branch. State the files you own before editing.
- Do not edit another agent's files. Report the needed change instead.
- Only one agent at a time changes the schema, migrations, shared types or dependencies.
- Agree on contracts (types, workflow payloads, key formats) before building both sides.

## Definition of done
- Typecheck, lint and build pass.
- Tests cover what you touched in: security, billing, tenant isolation, concurrency. Skip low-value tests.
- After each feature, or when the session gets long, write `docs/handoff/<branch>.md`: done, pending, decisions, next step. Read it when resuming.

## Ask first
Destructive migrations, new paid services, changes to auth, billing or the tenancy model.
