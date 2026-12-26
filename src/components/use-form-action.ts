"use client";

import { startTransition, useActionState, type SubmitEvent } from "react";
import type { FormState } from "@/app/actions/events";

/** Runs a form action without React's automatic form reset, so a rejected form keeps what was typed. */
export function useFormAction(action: (state: FormState, form: FormData) => Promise<FormState>) {
  const [state, dispatch, pending] = useActionState(action, {});
  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(() => dispatch(form));
  };
  return { state, pending, onSubmit };
}
