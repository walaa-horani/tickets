import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { AddTicketTypeForm, EditEventForm } from "@/components/event-forms";
import { Skeleton } from "@/components/site-header";
import { TicketTypeList } from "@/components/ticket-type-list";
import { toInputDateTime } from "@/lib/format";
import { getEvent } from "@/server/organizer";
import { requireOrganizer } from "@/server/tenant";

type Props = PageProps<"/dashboard/events/[eventId]">;

export default function EditEventPage({ params }: Props) {
  return (
    <div className="max-w-2xl">
      <h1 className="mb-6 text-3xl font-bold">Edit event</h1>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Editor params={params} />
      </Suspense>
    </div>
  );
}

async function Editor({ params }: { params: Props["params"] }) {
  const [tenantId, { eventId }] = await Promise.all([requireOrganizer(), params]);
  const event = z.uuid().safeParse(eventId).success ? await getEvent(tenantId, eventId) : undefined;
  if (!event) notFound();
  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-line bg-panel p-6">
        <EditEventForm
          event={{
            id: event.id,
            title: event.title,
            category: event.category,
            status: event.status,
            startsAt: toInputDateTime(event.startsAt),
            endsAt: toInputDateTime(event.endsAt),
          }}
        />
      </section>
      <section className="rounded-xl border border-line bg-panel p-6">
        <h2 className="mb-4 text-xl font-bold">Ticket types</h2>
        <TicketTypeList event={event} />
        <details className="mt-6 border-t border-line pt-4">
          <summary className="cursor-pointer py-2 font-semibold">Add a ticket type</summary>
          <div className="pt-4">
            <AddTicketTypeForm eventId={event.id} />
          </div>
        </details>
      </section>
    </div>
  );
}
