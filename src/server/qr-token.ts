import "server-only";
import { createHmac } from "node:crypto";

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
