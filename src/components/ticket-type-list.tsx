import type { OrganizerEvent } from "@/server/organizer";
import { PriceForm } from "./price-form";

/** An event's ticket types with sales so far and a quick price edit. */
export function TicketTypeList({ event }: { event: OrganizerEvent }) {
  return (
    <ul className="space-y-4">
      {event.ticketTypes.map((type) => (
        <li key={type.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
          <div className="min-w-0">
            <p className="font-semibold break-words">{type.name}</p>
            <p className="text-sm text-muted tabular-nums">
              {type.capacity === null ? "Seated" : `${type.reserved} of ${type.capacity} held or sold`}
            </p>
          </div>
          <PriceForm
            eventId={event.id}
            ticketTypeId={type.id}
            label={`${type.name}, ${event.title}`}
            priceMinor={type.priceMinor}
            currency={type.currency}
          />
        </li>
      ))}
    </ul>
  );
}
