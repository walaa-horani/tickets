import Link from "next/link";
import { Suspense } from "react";
import { Checkout } from "@/components/checkout";
import { SearchBar } from "@/components/search-bar";
import { SearchComparison } from "@/components/search-comparison";
import { SiteHeader, Skeleton } from "@/components/site-header";
import { formatClock, formatDay, formatMoney, formatMonth, formatWeekdayTime } from "@/lib/format";
import { getCatalog, getPlacesLeft, searchEventIds, type CatalogEvent } from "@/server/catalog";
import { getSession } from "@/server/session";
import { isOrganizer, storefrontTenantId } from "@/server/tenant";

type SearchParams = PageProps<"/">["searchParams"];

export default function BookingPage({ searchParams }: PageProps<"/">) {
  return (
    <>
      <SiteHeader href="/" tenant={storefrontTenantId}>
        <Suspense fallback={<Skeleton className="h-11 w-24" />}>
          <AccountLink />
        </Suspense>
      </SiteHeader>
      <main className="mx-auto max-w-6xl px-5 py-10 sm:py-14">
        <h1 className="mb-6 text-4xl font-bold sm:text-5xl">Upcoming events</h1>
        <Suspense fallback={<Skeleton className="h-14 w-full" />}>
          <SearchBar />
        </Suspense>
        {process.env.SEARCH_COMPARISON === "true" && (
          <Suspense>
            <Comparison searchParams={searchParams} />
          </Suspense>
        )}
        <Suspense fallback={<ResultsSkeleton />}>
          <Results searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

async function AccountLink() {
  const session = await getSession();
  const organizer = session && isOrganizer(session.role);
  return (
    <Link href={organizer ? "/dashboard" : "/login"} className="button-quiet shrink-0">
      {organizer ? "Dashboard" : session ? "Account" : "Log in"}
    </Link>
  );
}

const readQuery = ({ q }: Awaited<SearchParams>) => (typeof q === "string" ? q : "").trim().slice(0, 100);

async function Comparison({ searchParams }: { searchParams: SearchParams }) {
  const [tenantId, query] = await Promise.all([storefrontTenantId(), searchParams.then(readQuery)]);
  if (!query) return null;
  // The key shows the placeholder again for each new search.
  return (
    <Suspense key={query} fallback={<Skeleton className="mt-4 h-28" />}>
      <SearchComparison tenantId={tenantId} query={query} />
    </Suspense>
  );
}

async function Results({ searchParams }: { searchParams: SearchParams }) {
  const [tenantId, query] = await Promise.all([storefrontTenantId(), searchParams.then(readQuery)]);
  const ids = await searchEventIds(tenantId, query);
  const [catalog, placesLeft] = await Promise.all([getCatalog(tenantId, ids), getPlacesLeft(tenantId, ids)]);

  if (catalog.length === 0) {
    return (
      <p className="mt-10 text-lg text-muted">
        {query ? `No events match “${query}”. Try a shorter word.` : "No events on sale right now. Check back soon."}
      </p>
    );
  }
  const oldest = new Date(Math.min(...catalog.map((event) => event.cachedAt.getTime())));
  return (
    <>
      <ul className="mt-10 grid gap-5 lg:grid-cols-2">
        {catalog.map((event) => (
          <EventCard key={event.id} event={event} placesLeft={placesLeft} />
        ))}
      </ul>
      <p className="mt-6 text-sm text-muted tabular-nums">Prices as of {formatClock(oldest)}</p>
    </>
  );
}

function EventCard({ event, placesLeft }: { event: CatalogEvent; placesLeft: Map<string, number> }) {
  const cheapest = event.ticketTypes[0];
  if (!cheapest) return null;
  const when = formatWeekdayTime(event.startsAt);
  return (
    <li className="flex rounded-xl border border-line bg-panel">
      <div className="flex w-24 shrink-0 flex-col items-center justify-center py-6 sm:w-32">
        <span className="text-5xl font-extrabold tabular-nums sm:text-6xl">{formatDay(event.startsAt)}</span>
        <span className="mt-1 text-lg font-semibold">{formatMonth(event.startsAt)}</span>
      </div>
      <div className="tear flex min-w-0 flex-1 flex-col gap-6 p-5 sm:p-6">
        <div>
          <h2 className="text-xl font-bold break-words sm:text-2xl">{event.title}</h2>
          <p className="mt-1 text-muted">
            {event.category}, {when}
          </p>
        </div>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-3">
          <p className="text-lg font-semibold tabular-nums">
            {event.ticketTypes.length > 1 && <span className="font-normal text-muted">From </span>}
            {formatMoney(cheapest.priceMinor, cheapest.currency)}
          </p>
          <Checkout
            eventId={event.id}
            title={event.title}
            when={`${formatDay(event.startsAt)} ${formatMonth(event.startsAt)}, ${when}`}
            offers={event.ticketTypes.map(({ id, name, admission, priceMinor, currency }) => ({
              id,
              name,
              priceMinor,
              currency,
              seated: admission === "SEATED",
              left: placesLeft.get(id) ?? 0,
            }))}
          />
        </div>
      </div>
    </li>
  );
}

function ResultsSkeleton() {
  return (
    <div className="mt-10 grid gap-5 lg:grid-cols-2">
      {[0, 1, 2, 3].map((key) => (
        <Skeleton key={key} className="h-48" />
      ))}
    </div>
  );
}
