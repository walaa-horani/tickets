"use server";

import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { z } from "zod";
import { findLogin, signUpBuyer, signUpOrganizer } from "@/db/directory";
import { hashPassword, verifyPassword } from "@/lib/password";
import { log } from "@/server/log";
import { endSession, startSession } from "@/server/session";
import { homeOf } from "@/server/tenant";
import type { FormState } from "./events";

const email = z.string().trim().toLowerCase().pipe(z.email("Enter your email address."));
const credentials = z.object({
  email,
  password: z.string().min(1, "Enter your password.").max(200, "Use 200 characters or fewer."),
});
const account = {
  name: z.string().trim().min(1, "Enter your name.").max(100, "Use 100 characters or fewer."),
  email,
  password: z.string().min(8, "Use at least 8 characters.").max(200, "Use 200 characters or fewer."),
};
const signUpFields = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("buyer"), ...account }),
  z.object({
    kind: z.literal("organizer"),
    ...account,
    company: z.string().trim().min(1, "Enter your company's name.").max(100, "Use 100 characters or fewer."),
  }),
]);

const invalid = (error: z.ZodError): FormState => ({
  error: "Check the highlighted fields.",
  fields: z.flattenError(error).fieldErrors,
});

/** Nothing limits password guessing or mass sign-ups yet, so neither may go live. */
function refuseInProduction() {
  if (process.env.NODE_ENV === "production") throw new Error("Add rate limits to login and sign-up before deploying");
}

// Checked when the email is unknown, so both cases take equally long and do not reveal who has an account.
let unknownUserHash: Promise<string> | undefined;

/** One login for buyers and for every company. The session belongs to the account whose password matched. */
export async function login(_: FormState, form: FormData): Promise<FormState> {
  refuseInProduction();
  const parsed = credentials.safeParse(Object.fromEntries(form));
  if (!parsed.success) return invalid(parsed.error);
  const { password } = parsed.data;

  const accounts = await findLogin(parsed.data.email);
  if (accounts.length === 0) await verifyPassword(password, await (unknownUserHash ??= hashPassword(crypto.randomUUID())));
  const checked = await Promise.all(accounts.map((found) => verifyPassword(password, found.passwordHash)));
  const [user, ...others] = accounts.filter((_account, index) => checked[index]);
  if (!user) {
    log("info", "login failed", { tenant_id: accounts.map((found) => found.tenantId).join(",") || "unknown" });
    return { error: "Wrong email or password." };
  }
  // Sign-up gives each email one account, but older ones may share an email. Never guess which was meant.
  if (others.length > 0) {
    log("error", "login matches several companies", { tenant_id: accounts.map((found) => found.tenantId).join(",") });
    return { error: "This login exists at more than one company. Ask one of them to change it." };
  }

  await startSession(user.tenantId, user.userId);
  log("info", "login succeeded", { tenant_id: user.tenantId, user_id: user.userId });
  redirect(homeOf(user.role));
}

/** Creates a buyer, or a new company with its owner, and signs them in. */
export async function signUp(_: FormState, form: FormData): Promise<FormState> {
  refuseInProduction();
  const parsed = signUpFields.safeParse(Object.fromEntries(form));
  if (!parsed.success) return invalid(parsed.error);
  const fields = parsed.data;
  const passwordHash = await hashPassword(fields.password);

  const created =
    fields.kind === "organizer"
      ? await signUpOrganizer({ company: fields.company, slug: makeSlug(fields.company), name: fields.name, email: fields.email, passwordHash })
      : await signUpBuyer({ name: fields.name, email: fields.email, passwordHash });
  if (!created) {
    return { error: "Check the highlighted fields.", fields: { email: ["This email already has an account. Log in instead."] } };
  }

  await startSession(created.tenantId, created.userId);
  log("info", "signed up", { tenant_id: created.tenantId, user_id: created.userId, kind: fields.kind });
  redirect(fields.kind === "organizer" ? "/dashboard" : "/");
}

/** Like "harbour-hall-3f9a1c2b". The random end keeps two companies with the same name apart. */
function makeSlug(company: string): string {
  const words = company.normalize("NFKD").toLowerCase().match(/[a-z0-9]+/g) ?? [];
  // A name without Latin letters leaves nothing.
  const readable = words.join("-").slice(0, 40).replace(/-$/, "") || "company";
  return `${readable}-${randomBytes(4).toString("hex")}`;
}

export async function logout() {
  await endSession();
  redirect("/login");
}
