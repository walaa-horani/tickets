import { CreateEventForm } from "@/components/event-forms";

export default function NewEventPage() {
  return (
    <div className="max-w-2xl">
      <h1 className="mb-6 text-3xl font-bold">New event</h1>
      <div className="rounded-xl border border-line bg-panel p-6">
        <CreateEventForm />
      </div>
    </div>
  );
}
