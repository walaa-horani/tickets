"use server";

import { and, eq, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { withTenant } from "@/db";
import { userPasswords, users } from "@/db/schema";
import { hashPassword, verifyPassword } from "@/lib/password";
import { log } from "@/server/log";
import { endSession, startSession } from "@/server/session";
import { isOrganizer, storefrontTenantId } from "@/server/tenant";
import type { FormState } from "./events";

const credentials = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Enter your email address.")),
  password: z.string().min(1, "Enter your password.").max(200, "Use 200 characters or fewer."),
});

// Checked when the email is unknown, so both cases take equally long and do not reveal who has an account.
let unknownUserHash: Promise<string> | undefined;

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const tenantId = await storefrontTenantId();
  const parsed = credentials.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Check the highlighted fields.", fields: z.flattenError(parsed.error).fieldErrors };
  const { email, password } = parsed.data;

  const [user] = await withTenant(tenantId, (tx) =>
    tx
      .select({ id: users.id, role: users.role, passwordHash: userPasswords.passwordHash })
      .from(users)
      .innerJoin(userPasswords, and(eq(userPasswords.tenantId, users.tenantId), eq(userPasswords.userId, users.id)))
      .where(and(eq(users.tenantId, tenantId), eq(users.email, email), isNull(users.disabledAt))),
  );
  const correct = await verifyPassword(password, user?.passwordHash ?? (await (unknownUserHash ??= hashPassword(crypto.randomUUID()))));
  if (!user || !correct) {
    log("info", "login failed", { tenant_id: tenantId, user_id: user?.id });
    return { error: "Wrong email or password." };
  }

  await startSession(tenantId, user.id);
  log("info", "login succeeded", { tenant_id: tenantId, user_id: user.id });
  redirect(isOrganizer(user.role) ? "/dashboard" : "/login");
}

export async function logout() {
  await endSession();
  redirect("/login");
}
