"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { formatMoney } from "@/lib/format";
import { MAX_PER_ORDER, useCheckout } from "./use-checkout";

export interface Offer {
  id: string;
  name: string;
  priceMinor: number;
  currency: string;
  /** Bought on the seat picker page. */
  seated: boolean;
  left: number;
}

const available = (offer: Offer) => Math.min(offer.left, MAX_PER_ORDER);

export function Checkout({ eventId, title, when, offers }: { eventId: string; title: string; when: string; offers: Offer[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { submit, changed, error, pending } = useCheckout();
  const [selectedId, setSelectedId] = useState<string>();
  const [quantity, setQuantity] = useState(1);
  const id = useId();

  const onSale = offers.filter((offer) => available(offer) > 0);
  const selected = onSale.find((offer) => offer.id === selectedId) ?? onSale[0];
  if (!selected) {
    return (
      <button type="button" disabled className="button">
        Sold out
      </button>
    );
  }
  const count = Math.min(quantity, available(selected));

  return (
    <>
      <button type="button" className="button" aria-label={`Checkout: ${title}`} onClick={() => dialog.current?.showModal()}>
        Checkout
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-title`}
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-line bg-panel p-6 text-ink"
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const email = String(new FormData(event.currentTarget).get("email"));
            submit({ eventId, ticketTypeId: selected.id, want: { quantity: count }, email });
          }}
          onChange={changed}
          className="space-y-5"
        >
          <div>
            <h2 id={`${id}-title`} className="text-2xl font-bold">
              {title}
            </h2>
            <p className="mt-1 text-muted">{when}</p>
          </div>

          <fieldset>
            <legend className="mb-1.5 text-sm font-semibold">Ticket</legend>
            <div className="divide-y divide-line rounded-lg border border-field">
              {offers.map((offer) => (
                <label key={offer.id} className="flex min-h-12 items-center gap-3 px-3 py-2 has-disabled:text-muted">
                  <input
                    type="radio"
                    name="ticketType"
                    className="size-4 accent-ink"
                    disabled={available(offer) === 0}
                    checked={offer.id === selected.id}
                    onChange={() => setSelectedId(offer.id)}
                  />
                  <span className="flex-1">{offer.name}</span>
                  <span className="font-semibold tabular-nums">
                    {offer.left === 0 ? "Sold out" : formatMoney(offer.priceMinor, offer.currency)}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {!selected.seated && (
            <div className="grid grid-cols-[6rem_1fr] gap-4">
              <div>
                <label htmlFor={`${id}-quantity`} className="mb-1.5 block text-sm font-semibold">
                  Quantity
                </label>
                <select
                  id={`${id}-quantity`}
                  className="field"
                  value={count}
                  onChange={(event) => setQuantity(Number(event.target.value))}
                >
                  {Array.from({ length: available(selected) }, (_, index) => (
                    <option key={index}>{index + 1}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`${id}-email`} className="mb-1.5 block text-sm font-semibold">
                  Email for tickets
                </label>
                <input id={`${id}-email`} name="email" type="email" required autoComplete="email" className="field" />
              </div>
            </div>
          )}

          <p role="alert" className="text-sm text-bad empty:hidden">
            {error}
          </p>
          <div className="flex gap-3">
            {selected.seated ? (
              // Next.js keeps this page alive in the background, and an open modal would block the next one.
              <Link href={`/events/${eventId}/seats/${selected.id}`} className="button flex-1" onClick={() => dialog.current?.close()}>
                Choose seats
              </Link>
            ) : (
              <button type="submit" disabled={pending} className="button flex-1 tabular-nums">
                {pending ? "Opening payment" : `Pay ${formatMoney(selected.priceMinor * count, selected.currency)}`}
              </button>
            )}
            <button type="button" className="button-quiet" onClick={() => dialog.current?.close()}>
              Close
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
