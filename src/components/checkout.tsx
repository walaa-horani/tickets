"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { startCheckout } from "@/app/actions/checkout";
import { formatMoney } from "@/lib/format";

export interface Offer {
  id: string;
  name: string;
  priceMinor: number;
  currency: string;
  /** Undefined for seated tickets, which need a seat picker. */
  left?: number;
}

const MAX_PER_ORDER = 10;
const available = (offer: Offer) => Math.min(offer.left ?? 0, MAX_PER_ORDER);

export function Checkout({ eventId, title, when, offers }: { eventId: string; title: string; when: string; offers: Offer[] }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  // One key per attempt: a retry after a lost response returns the same order.
  const checkoutKey = useRef<string>(undefined);
  const [selectedId, setSelectedId] = useState<string>();
  const [quantity, setQuantity] = useState(1);
  const [error, setError] = useState<string>();
  const [pending, startSubmit] = useTransition();
  const id = useId();

  const onSale = offers.filter((offer) => available(offer) > 0);
  const selected = onSale.find((offer) => offer.id === selectedId) ?? onSale[0];
  if (!selected) {
    const soldOut = offers.every((offer) => offer.left !== undefined);
    return (
      <button type="button" disabled className="button">
        {soldOut ? "Sold out" : "Not on sale online"}
      </button>
    );
  }
  const count = Math.min(quantity, available(selected));

  const submit = (email: string) =>
    startSubmit(async () => {
      setError(undefined);
      checkoutKey.current ??= crypto.randomUUID();
      try {
        const result = await startCheckout({
          eventId,
          ticketTypeId: selected.id,
          quantity: count,
          email,
          checkoutKey: checkoutKey.current,
        });
        if ("error" in result) {
          setError(result.error);
          return;
        }
        checkoutKey.current = undefined;
        dialog.current?.close();
        router.push(`/orders/${result.orderId}`);
      } catch {
        setError("Connection lost. Try again, you will not be charged twice.");
      }
    });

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
            submit(String(new FormData(event.currentTarget).get("email")));
          }}
          onChange={() => {
            // Different details are a different order.
            checkoutKey.current = undefined;
          }}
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
                    {offer.left === undefined
                      ? "Not online"
                      : offer.left === 0
                        ? "Sold out"
                        : formatMoney(offer.priceMinor, offer.currency)}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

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

          <p role="alert" className="text-sm text-bad empty:hidden">
            {error}
          </p>
          <div className="flex gap-3">
            <button type="submit" disabled={pending} className="button flex-1 tabular-nums">
              {pending ? "Reserving" : `Checkout ${formatMoney(selected.priceMinor * count, selected.currency)}`}
            </button>
            <button type="button" className="button-quiet" onClick={() => dialog.current?.close()}>
              Close
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
