import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed ticket token: `v1.<ticketId>.<signature>`. The signature also covers the tenant, so a
 * scanner must verify it with the tenant from its own session. Contains no personal data.
 */
export function signTicket(tenantId: string, ticketId: string): string {
  const secret = process.env.TICKET_QR_SECRET;
  if (!secret || secret.length < 32) throw new Error("TICKET_QR_SECRET must be at least 32 characters");
  const signature = createHmac("sha256", secret).update(`v1:${tenantId}:${ticketId}`).digest("base64url");
  return `v1.${ticketId}.${signature}`;
}

const TOKEN = /^v1\.([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.[A-Za-z0-9_-]{43}$/;

/**
 * The ticket ID in a scanned token, or undefined when this tenant did not sign it. Pass the tenant of
 * the session: another company's ticket then fails exactly like a fake one.
 */
export function verifyTicket(tenantId: string, token: string): string | undefined {
  const ticketId = TOKEN.exec(token)?.[1];
  if (!ticketId) return undefined;
  // The pattern fixes the length, which timingSafeEqual needs to be equal.
  return timingSafeEqual(Buffer.from(token), Buffer.from(signTicket(tenantId, ticketId))) ? ticketId : undefined;
}
