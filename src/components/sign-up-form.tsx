"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { signUp } from "@/app/actions/auth";
import { Input, Submit } from "./form-fields";
import { useFormAction } from "./use-form-action";

const KINDS = [
  { value: "buyer", title: "I want to buy tickets", detail: "Find events and keep your tickets in one place." },
  { value: "organizer", title: "I organize events", detail: "Create your company, publish events and sell tickets." },
] as const;
type Kind = (typeof KINDS)[number]["value"];

/** Next.js keeps visited pages mounted. The key gives each visit an empty form. */
export function SignUpForm() {
  return <SignUpFields key={useRouter().bfcacheId} />;
}

function SignUpFields() {
  const { state, pending, onSubmit } = useFormAction(signUp);
  const [kind, setKind] = useState<Kind>("buyer");
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      <fieldset>
        <legend className="mb-3 text-lg font-bold">What brings you here?</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {KINDS.map(({ value, title, detail }) => (
            <label
              key={value}
              className="flex cursor-pointer flex-col gap-2 rounded-lg border-2 border-line p-4 hover:border-field has-checked:border-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--focus)"
            >
              <span className="flex items-start gap-2.5 font-semibold">
                <input
                  type="radio"
                  name="kind"
                  value={value}
                  checked={kind === value}
                  onChange={() => setKind(value)}
                  className="mt-1 size-4 shrink-0 accent-ink outline-none"
                />
                {title}
              </span>
              <span className="text-sm text-muted">{detail}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {kind === "organizer" && <Input label="Company name" name="company" autoComplete="organization" maxLength={100} state={state} />}
      <Input label="Your name" name="name" autoComplete="name" maxLength={100} state={state} />
      <Input label="Email" name="email" type="email" autoComplete="username" state={state} />
      <Input label="Password, at least 8 characters" name="password" type="password" autoComplete="new-password" state={state} />
      <Submit
        state={state}
        pending={pending}
        label={kind === "organizer" ? "Create company" : "Create account"}
        pendingLabel="Creating"
      />
    </form>
  );
}
