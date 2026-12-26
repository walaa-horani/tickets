"use client";

import { useRouter } from "next/navigation";
import { login } from "@/app/actions/auth";
import { Input, Submit } from "./form-fields";
import { useFormAction } from "./use-form-action";

/** Next.js keeps visited pages mounted. The key gives each visit an empty form. */
export function LoginForm() {
  return <LoginFields key={useRouter().bfcacheId} />;
}

function LoginFields() {
  const { state, pending, onSubmit } = useFormAction(login);
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      <Input label="Email" name="email" type="email" autoComplete="username" state={state} />
      <Input label="Password" name="password" type="password" autoComplete="current-password" state={state} />
      <Submit state={state} pending={pending} label="Log in" pendingLabel="Logging in" />
    </form>
  );
}
