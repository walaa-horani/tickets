"use client";

import { useId, useState } from "react";
import { formatMoney } from "@/lib/format";
import type { SeatRow } from "@/server/catalog";
import { MAX_PER_ORDER, useCheckout } from "./use-checkout";

interface Props {
  eventId: string;
  ticketTypeId: string;
  priceMinor: number;
  currency: string;
  rows: SeatRow[];
}

export function SeatPicker({ eventId, ticketTypeId, priceMinor, currency, rows }: Props) {
  const { submit, changed, error, pending } = useCheckout();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const id = useId();

  // The page refreshes itself, so a chosen seat can turn out to be taken.
  const selected = rows.flatMap((row) => row.seats).filter((seat) => chosen.has(seat.id) && !seat.taken);
  const full = selected.length >= MAX_PER_ORDER;
  const toggle = (seatId: string) => {
    changed();
    const next = new Set(selected.map((seat) => seat.id));
    if (!next.delete(seatId)) next.add(seatId);
    setChosen(next);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const email = String(new FormData(event.currentTarget).get("email"));
        submit({ eventId, ticketTypeId, want: { seatIds: selected.map((seat) => seat.id) }, email });
      }}
      className="grid gap-8 lg:grid-cols-[1fr_20rem] lg:items-start"
    >
      <div className="min-w-0">
        <ul className="mb-6 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
          <li className="flex items-center gap-2">
            <span className="size-5 rounded border border-field bg-panel" /> Free
          </li>
          <li className="flex items-center gap-2">
            <span className="size-5 rounded bg-ink" /> Your choice
          </li>
          <li className="flex items-center gap-2">
            <span className="size-5 rounded bg-line" /> Taken
          </li>
        </ul>
        <div className="space-y-8">
          {[...new Set(rows.map((row) => row.section))].map((section) => (
            <fieldset key={section} className="min-w-0">
              <legend className="mb-3 text-xl font-bold">{section}</legend>
              <div className="space-y-2 overflow-x-auto p-1">
                {rows.filter((row) => row.section === section).map((row) => (
                  <div key={row.label} className="flex items-center gap-1.5">
                    <span aria-hidden className="w-8 shrink-0 text-sm font-semibold text-muted">
                      {row.label}
                    </span>
                    {row.seats.map((seat) => (
                      <label
                        key={seat.id}
                        className="relative flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-md border border-field bg-panel text-sm font-semibold tabular-nums hover:border-ink has-checked:border-ink has-checked:bg-ink has-checked:text-panel has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--focus) has-disabled:cursor-not-allowed has-disabled:border-line has-disabled:bg-line has-disabled:text-muted"
                      >
                        <input
                          type="checkbox"
                          className="sr-only"
                          aria-label={seat.taken ? `${seat.label}, taken` : seat.label}
                          checked={!seat.taken && chosen.has(seat.id)}
                          disabled={seat.taken || (full && !chosen.has(seat.id))}
                          onChange={() => toggle(seat.id)}
                        />
                        <span aria-hidden>{seat.number}</span>
                      </label>
                    ))}
                  </div>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      </div>

      <div className="space-y-5 rounded-xl border border-line bg-panel p-6 lg:sticky lg:top-6">
        <div role="status">
          <h2 className="text-xl font-bold">
            {selected.length === 0 ? "No seats chosen" : `${selected.length} ${selected.length === 1 ? "seat" : "seats"}`}
          </h2>
          {full && <p className="mt-1 text-sm text-muted">That is the most you can buy at once.</p>}
        </div>
        {selected.length > 0 && (
          <ul className="space-y-1 text-muted">
            {selected.map((seat) => (
              <li key={seat.id}>{seat.label}</li>
            ))}
          </ul>
        )}
        <div>
          <label htmlFor={`${id}-email`} className="mb-1.5 block text-sm font-semibold">
            Email for tickets
          </label>
          <input id={`${id}-email`} name="email" type="email" required autoComplete="email" className="field" onChange={changed} />
        </div>
        <p role="alert" className="text-sm text-bad empty:hidden">
          {error}
        </p>
        <button type="submit" disabled={pending || selected.length === 0} className="button w-full tabular-nums">
          {pending ? "Opening payment" : selected.length === 0 ? "Choose a seat" : `Pay ${formatMoney(priceMinor * selected.length, currency)}`}
        </button>
      </div>
    </form>
  );
}
