import { Suspense } from "react";
import { CreateEventForm } from "@/components/event-forms";
import { Skeleton } from "@/components/site-header";
import { requireOrganizer } from "@/server/tenant";

export default function NewEventPage() {
  return (
    <div className="max-w-2xl">
      <h1 className="mb-6 text-3xl font-bold">New event</h1>
      <div className="rounded-xl border border-line bg-panel p-6">
        <Suspense fallback={<Skeleton className="h-96" />}>
          <Form />
        </Suspense>
      </div>
    </div>
  );
}

async function Form() {
  await requireOrganizer();
  return <CreateEventForm />;
}
