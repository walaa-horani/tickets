"use client";

import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import type { FormState } from "@/app/actions/events";

export function Input({ label, state, className, ...input }: { label: string; name: string; state: FormState } & InputHTMLAttributes<HTMLInputElement>) {
  const error = state.fields?.[input.name]?.[0];
  return (
    <Labelled label={label} error={error} className={className}>
      {(id) => (
        <input id={id} autoComplete="off" aria-invalid={Boolean(error)} aria-describedby={`${id}-error`} className="field" {...input} />
      )}
    </Labelled>
  );
}

export function Labelled({ label, error, className, children }: { label: string; error?: string; className?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">
        {label}
      </label>
      {children(id)}
      <p id={`${id}-error`} className="mt-1.5 text-sm text-bad empty:hidden">
        {error}
      </p>
    </div>
  );
}

export function Submit({ state, pending, label, pendingLabel = "Saving" }: { state: FormState; pending: boolean; label: string; pendingLabel?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-4">
      <button type="submit" disabled={pending} className="button">
        {pending ? pendingLabel : label}
      </button>
      <p role="status" className={`text-sm ${state.error ? "text-bad" : "text-ok"}`}>
        {!pending && (state.error ?? state.ok)}
      </p>
    </div>
  );
}
