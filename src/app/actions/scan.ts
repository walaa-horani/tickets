"use server";

import { z } from "zod";
import { formatDateTime, formatTimestamp } from "@/lib/format";
import { checkIn } from "@/server/check-in";
import { log } from "@/server/log";
import { verifyTicket } from "@/server/qr-token";
import { mayScan } from "@/server/redis/scan-limit";
import { requireDoorStaff } from "@/server/tenant";

export interface ScannedTicket {
  eventTitle: string;
  startsAt: string;
  ticketTypeName: string;
  seat?: string;
}
export type ScanResult =
  | { outcome: "admitted"; ticket: ScannedTicket }
  | { outcome: "used"; ticket: ScannedTicket; checkedInAt: string }
  | { outcome: "void" | "invalid" | "limited" };

/** Checks in the ticket of a scanned QR code. The company comes from the session, never from the browser. */
export async function checkInTicket(token: string): Promise<ScanResult> {
  const { tenantId, userId } = await requireDoorStaff();
  const trace = { tenant_id: tenantId, user_id: userId };
  if (!(await mayScan(tenantId, userId))) {
    log("info", "ticket scanned", { ...trace, outcome: "limited" });
    return { outcome: "limited" };
  }

  // A fake, another company's ticket and a QR code of something else all end here, with the same answer.
  const code = z.string().max(200).safeParse(token);
  const ticketId = code.success ? verifyTicket(tenantId, code.data) : undefined;
  const found = ticketId ? await checkIn(tenantId, ticketId, userId) : undefined;
  if (!found) {
    // The token itself is never logged: whoever reads it could use the ticket.
    log("info", "ticket scanned", { ...trace, ticket_id: ticketId, outcome: "invalid" });
    return { outcome: "invalid" };
  }

  const { outcome, checkedInAt, correlationId, eventTitle, ticketTypeName, seat, startsAt } = found;
  log("info", "ticket scanned", { ...trace, correlation_id: correlationId, ticket_id: ticketId, outcome });
  const ticket = { eventTitle, ticketTypeName, seat, startsAt: formatDateTime(startsAt) };
  if (outcome === "admitted") return { outcome, ticket };
  if (outcome === "used" && checkedInAt) return { outcome, ticket, checkedInAt: formatTimestamp(checkedInAt) };
  return { outcome: "void" };
}
