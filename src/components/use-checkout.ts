"use client";

import { useRef, useState, useTransition } from "react";
import { startCheckout, type CheckoutInput } from "@/app/actions/checkout";

export const MAX_PER_ORDER = 10;

/** Starts a checkout and sends the browser to Stripe. Call `changed` whenever the buyer edits the order. */
export function useCheckout() {
  // One key per attempt: a retry after a lost response, or the back button, returns the same order.
  const checkoutKey = useRef<string>(undefined);
  const [error, setError] = useState<string>();
  const [pending, startSubmit] = useTransition();

  const submit = (order: Omit<CheckoutInput, "checkoutKey">) =>
    startSubmit(async () => {
      setError(undefined);
      checkoutKey.current ??= crypto.randomUUID();
      try {
        const result = await startCheckout({ ...order, checkoutKey: checkoutKey.current });
        if ("error" in result) setError(result.error);
        else window.location.assign(result.url);
      } catch {
        setError("Connection lost. Try again, you will not be charged twice.");
      }
    });

  const changed = () => {
    // Different details are a different order.
    checkoutKey.current = undefined;
  };

  return { submit, changed, error, pending };
}
