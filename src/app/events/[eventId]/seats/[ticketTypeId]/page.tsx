import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { AutoRefresh } from "@/components/auto-refresh";
import { SeatPicker } from "@/components/seat-picker";
import { Organizer, SiteHeader, Skeleton } from "@/components/site-header";
import { formatDateTime, formatMoney } from "@/lib/format";
import { getSeatMap } from "@/server/catalog";
import { findEventTenant } from "@/server/marketplace";

export const metadata: Metadata = { title: "Choose your seats" };

type Props = PageProps<"/events/[eventId]/seats/[ticketTypeId]">;

export default function SeatsPage({ params }: Props) {
  return (
    <>
      <SiteHeader href="/" />
      <main className="mx-auto max-w-6xl px-5 py-10 sm:py-14">
        <Suspense fallback={<Skeleton className="h-96" />}>
          <Seats params={params} />
        </Suspense>
      </main>
    </>
  );
}

async function Seats({ params }: { params: Props["params"] }) {
  const { eventId, ticketTypeId } = await params;
  const valid = z.uuid().safeParse(eventId).success && z.uuid().safeParse(ticketTypeId).success;
  const tenantId = valid ? await findEventTenant(eventId) : undefined;
  const map = tenantId && (await getSeatMap(tenantId, eventId, ticketTypeId));
  if (!map) notFound();
  return (
    <>
      <AutoRefresh seconds={5} />
      <Organizer tenantId={tenantId} />
      <h1 className="text-4xl font-bold break-words sm:text-5xl">{map.title}</h1>
      <p className="mt-3 mb-10 text-lg text-muted">
        {formatDateTime(map.startsAt)}. {map.name}, {formatMoney(map.priceMinor, map.currency)} per seat.
      </p>
      <SeatPicker eventId={eventId} ticketTypeId={ticketTypeId} priceMinor={map.priceMinor} currency={map.currency} rows={map.rows} />
    </>
  );
}
