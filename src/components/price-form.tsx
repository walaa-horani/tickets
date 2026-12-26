"use client";

import { updatePrice } from "@/app/actions/events";
import { toDecimal } from "@/lib/format";
import { useFormAction } from "./use-form-action";

interface Props {
  eventId: string;
  ticketTypeId: string;
  label: string;
  priceMinor: number;
  currency: string;
}

export function PriceForm({ eventId, ticketTypeId, label, priceMinor, currency }: Props) {
  const { state, pending, onSubmit } = useFormAction(updatePrice.bind(null, eventId, ticketTypeId));
  const messageId = `price-${ticketTypeId}`;
  return (
    <form onSubmit={onSubmit} className="w-full sm:w-auto">
      <div className="flex items-center gap-2">
        <span className="font-mono text-sm text-muted">{currency}</span>
        <input
          // Remounts when the saved price changes, so the input always starts from it.
          key={priceMinor}
          name="price"
          inputMode="decimal"
          autoComplete="off"
          defaultValue={toDecimal(priceMinor, currency)}
          aria-label={`Price of ${label}`}
          aria-describedby={messageId}
          aria-invalid={Boolean(state.error)}
          className="field min-w-0 flex-1 text-right tabular-nums sm:w-28 sm:flex-none"
        />
        <button type="submit" disabled={pending} className="button-quiet w-20">
          {pending ? "Saving" : "Save"}
        </button>
      </div>
      <p id={messageId} role="status" className={`text-sm sm:text-right ${state.error ? "text-bad" : "text-ok"}`}>
        {(state.error ?? state.ok) && <span className="block pt-1.5">{state.error ?? state.ok}</span>}
      </p>
    </form>
  );
}
