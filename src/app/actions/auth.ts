"use server";

import { and, eq, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { withTenant } from "@/db";
import { userPasswords, users } from "@/db/schema";
import { hashPassword, verifyPassword } from "@/lib/password";
import { log } from "@/server/log";
import { endSession, startSession } from "@/server/session";
import { isOrganizer, marketplaceTenantIds } from "@/server/tenant";
import type { FormState } from "./events";

const credentials = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Enter your email address.")),
  password: z.string().min(1, "Enter your password.").max(200, "Use 200 characters or fewer."),
});

// Checked when the email is unknown, so both cases take equally long and do not reveal who has an account.
let unknownUserHash: Promise<string> | undefined;

/** The active user with this email and password in one company, or undefined. */
async function findUser(tenantId: string, email: string, password: string) {
  const [user] = await withTenant(tenantId, (tx) =>
    tx
      .select({ id: users.id, role: users.role, passwordHash: userPasswords.passwordHash })
      .from(users)
      .innerJoin(userPasswords, and(eq(userPasswords.tenantId, users.tenantId), eq(userPasswords.userId, users.id)))
      .where(and(eq(users.tenantId, tenantId), eq(users.email, email), isNull(users.disabledAt))),
  );
  const correct = await verifyPassword(password, user?.passwordHash ?? (await (unknownUserHash ??= hashPassword(crypto.randomUUID()))));
  return user && correct ? { tenantId, id: user.id, role: user.role } : undefined;
}

/**
 * One login for every company on the booking page. Each company is asked separately, and the session
 * then belongs to the company whose password matched, so it opens that company's dashboard only.
 */
export async function login(_: FormState, form: FormData): Promise<FormState> {
  const tenantIds = await marketplaceTenantIds();
  const parsed = credentials.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Check the highlighted fields.", fields: z.flattenError(parsed.error).fieldErrors };
  const { email, password } = parsed.data;

  const matches = (await Promise.all(tenantIds.map((tenantId) => findUser(tenantId, email, password)))).filter((user) => user !== undefined);
  const [user, ...others] = matches;
  if (!user) {
    log("info", "login failed", { tenant_id: tenantIds.join(",") });
    return { error: "Wrong email or password." };
  }
  // The same email may exist in two companies. Never guess which one was meant.
  if (others.length > 0) {
    log("error", "login matches several companies", { tenant_id: matches.map((match) => match.tenantId).join(",") });
    return { error: "This login exists at more than one company. Ask one of them to change it." };
  }

  await startSession(user.tenantId, user.id);
  log("info", "login succeeded", { tenant_id: user.tenantId, user_id: user.id });
  redirect(isOrganizer(user.role) ? "/dashboard" : "/login");
}

export async function logout() {
  await endSession();
  redirect("/login");
}
