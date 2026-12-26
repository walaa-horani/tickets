# Handoff: CI pipeline

## Done
- `.github/workflows/ci.yml` runs on every pull request to `main` and on every push to `main`.
- `Typecheck, lint, migrations`: also fails when `src/db/schema` changed without a migration.
- `Database tests`: runs `pnpm test` on a temporary Neon branch.

## Setup in GitHub
- Secret `NEON_API_KEY`: a Neon key limited to the `tickets` project.
- Variable `NEON_PROJECT_ID`: the Neon project ID.
- To block merging on red, protect `main` and require both checks. Private repositories need a paid GitHub plan for this.

## Decisions
- Actions are pinned to commit SHAs, because tags can be moved.
- Runs are never cancelled midway, so tests can delete their Neon branch. Branches also expire after one hour.
- CI never touches the Neon `main` branch. Migrating it is still manual: `pnpm db:migrate`.

## Next step
Decide whether merging to `main` should migrate the Neon `main` branch automatically.
