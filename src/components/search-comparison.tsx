import { compareSearch, type Timing } from "@/server/search-comparison";

/** Demo panel: the same search in Redis and in PostgreSQL. Shown only with SEARCH_COMPARISON=true. */
export async function SearchComparison({ tenantIds, query }: { tenantIds: string[]; query: string }) {
  const { redis, database } = await compareSearch(tenantIds, query);
  return (
    <section aria-label="Search comparison" className="mt-4 rounded-xl border border-line bg-panel p-5">
      <dl className="grid grid-cols-2 gap-6">
        <Engine name="Redis Search" timing={redis} />
        <Engine name="PostgreSQL" timing={database} />
      </dl>
      <p className="mt-3 text-sm text-muted">Time the app waited, including the network.</p>
    </section>
  );
}

function Engine({ name, timing }: { name: string; timing: Timing }) {
  return (
    <div>
      <dt className="font-semibold">{name}</dt>
      <dd className="mt-1 flex flex-wrap items-baseline gap-x-3">
        <span className="text-3xl font-bold tabular-nums">{timing ? `${timing.ms} ms` : "Failed"}</span>
        {timing && (
          <span className={timing.found > 0 ? "text-ok" : "text-bad"}>
            {timing.found === 0 ? "Nothing found" : `${timing.found} ${timing.found === 1 ? "event" : "events"} found`}
          </span>
        )}
      </dd>
    </div>
  );
}
