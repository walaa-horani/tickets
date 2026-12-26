import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, lte, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { cache } from "react";
import { z } from "zod";
import { withTenant } from "@/db";
import { sessions, users } from "@/db/schema";

const COOKIE = "session";
const LIFETIME_SECONDS = 7 * 24 * 60 * 60;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * The cookie is `<tenantId>.<random token>`. Sessions are tenant data, so the ID only says which
 * tenant to look in. It is not trusted until that tenant has a live session for the token.
 */
async function readCookie() {
  const [tenantId, token] = (await cookies()).get(COOKIE)?.value.split(".") ?? [];
  if (!token || !z.uuid().safeParse(tenantId).success) return undefined;
  return { tenantId: tenantId as string, tokenHash: hashToken(token) };
}

/** The signed-in user, or undefined. Reads the current role, so a role change or disabling applies at once. */
export const getSession = cache(async () => {
  const cookie = await readCookie();
  if (!cookie) return undefined;
  const [session] = await withTenant(cookie.tenantId, (tx) =>
    tx
      .select({ tenantId: sessions.tenantId, userId: users.id, name: users.name, role: users.role })
      .from(sessions)
      .innerJoin(users, and(eq(users.tenantId, sessions.tenantId), eq(users.id, sessions.userId)))
      .where(
        and(
          eq(sessions.tenantId, cookie.tenantId),
          eq(sessions.tokenHash, cookie.tokenHash),
          gt(sessions.expiresAt, sql`now()`),
          isNull(users.disabledAt),
        ),
      ),
  );
  return session;
});

/** Signs the browser in with a new token, replacing any earlier session it had. */
export async function startSession(tenantId: string, userId: string) {
  await endSession();
  const token = randomBytes(32).toString("base64url");
  await withTenant(tenantId, async (tx) => {
    // Nothing else removes expired sessions.
    await tx
      .delete(sessions)
      .where(and(eq(sessions.tenantId, tenantId), eq(sessions.userId, userId), lte(sessions.expiresAt, sql`now()`)));
    await tx.insert(sessions).values({
      tenantId,
      userId,
      tokenHash: hashToken(token),
      expiresAt: sql`now() + make_interval(secs => ${LIFETIME_SECONDS})`,
    });
  });
  (await cookies()).set(COOKIE, `${tenantId}.${token}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: LIFETIME_SECONDS,
  });
}

/** Deletes the session itself, so a copied cookie stops working too. */
export async function endSession() {
  const cookie = await readCookie();
  if (cookie) {
    await withTenant(cookie.tenantId, (tx) =>
      tx
        .delete(sessions)
        .where(and(eq(sessions.tenantId, cookie.tenantId), eq(sessions.tokenHash, cookie.tokenHash))),
    );
  }
  (await cookies()).delete(COOKIE);
}
