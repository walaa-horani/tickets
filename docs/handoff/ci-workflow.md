# Handoff: CI workflow

## Done
`.github/workflows/ci.yml` runs on every pull request to `main` and every push to `main`. Two jobs run in parallel:
- **Typecheck, lint, schema**: also fails when `src/db/schema` changed without a migration.
- **Migrations and tests**: applies all migrations to an empty PostgreSQL 18 container, then runs `pnpm test` if `package.json` has a `test` script.

It needs no secrets and never connects to Neon.

## Decisions
- Actions are pinned to commit SHAs, because tags can be moved.
- There are no automated tests yet, by decision. The step shows a notice until a `test` script exists.

## Pending
- Add a build step when the Next.js app exists.
- To block merging on red, protect `main` and require both jobs.
- Migrating Neon is still manual: `pnpm db:migrate`.
