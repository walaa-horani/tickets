"use client";

import { useRouter } from "next/navigation";
import { addTicketType, createEvent, updateEvent, type FormState } from "@/app/actions/events";
import { Input, Labelled, Submit } from "./form-fields";
import { useFormAction } from "./use-form-action";

interface EventValues {
  id: string;
  title: string;
  category: string;
  status: string;
  startsAt: string;
  endsAt: string;
}

/** Next.js keeps visited pages mounted. The key gives each visit an empty form, and Back keeps the draft. */
export function CreateEventForm() {
  return <CreateEventFields key={useRouter().bfcacheId} />;
}

function CreateEventFields() {
  const { state, pending, onSubmit } = useFormAction(createEvent);
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      <EventFields state={state} />
      <div className="border-t border-line pt-6">
        <h2 className="mb-4 text-xl font-bold">First ticket type</h2>
        <TicketTypeFields state={state} />
      </div>
      <Submit state={state} pending={pending} label="Create event" />
    </form>
  );
}

export function EditEventForm({ event }: { event: EventValues }) {
  const { state, pending, onSubmit } = useFormAction(updateEvent.bind(null, event.id));
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      <EventFields state={state} event={event} />
      <Submit state={state} pending={pending} label="Save event" />
    </form>
  );
}

export function AddTicketTypeForm({ eventId }: { eventId: string }) {
  const { state, pending, onSubmit } = useFormAction(addTicketType.bind(null, eventId));
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      <TicketTypeFields state={state} />
      <Submit state={state} pending={pending} label="Add ticket type" />
    </form>
  );
}

function EventFields({ state, event }: { state: FormState; event?: EventValues }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Input label="Title" name="title" state={state} defaultValue={event?.title} className="sm:col-span-2" />
      <Input
        label="Category"
        name="category"
        placeholder="Concert"
        state={state}
        defaultValue={event?.category}
        className="sm:col-span-2"
      />
      <Input label="Starts (UTC)" name="startsAt" type="datetime-local" state={state} defaultValue={event?.startsAt} />
      <Input label="Ends (UTC)" name="endsAt" type="datetime-local" state={state} defaultValue={event?.endsAt} />
      <Labelled label="Status">
        {(id) => (
          <select id={id} name="status" defaultValue={event?.status ?? "DRAFT"} className="field">
            <option value="DRAFT">Draft, hidden from buyers</option>
            <option value="PUBLISHED">Published, on sale</option>
            {event && <option value="CANCELLED">Cancelled, not on sale</option>}
          </select>
        )}
      </Labelled>
    </div>
  );
}

function TicketTypeFields({ state }: { state: FormState }) {
  return (
    <div className="grid grid-cols-2 gap-4">
      <Input label="Name" name="name" placeholder="General admission" state={state} className="col-span-2 sm:col-span-1" />
      <Input label="Capacity" name="capacity" inputMode="numeric" state={state} className="col-span-2 sm:col-span-1" />
      <Input label="Price" name="price" inputMode="decimal" placeholder="45.00" state={state} />
      <Labelled label="Currency">
        {(id) => (
          <select id={id} name="currency" className="field">
            <option>EUR</option>
            <option>USD</option>
            <option>GBP</option>
          </select>
        )}
      </Labelled>
    </div>
  );
}
