import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { withTenant } from "@/db";
import { orderItems, tickets } from "@/db/schema";
import { logStep, type FulfilmentPayload } from "./trigger";

/**
 * One ticket per purchased unit. The unique constraint on (tenant, order item, unit) skips those that
 * exist. The QR code is not stored: signTicket derives the same token from the ticket ID every time.
 */
export async function issueTickets(payload: FulfilmentPayload): Promise<void> {
  const { tenantId, orderId } = payload;
  const issued = await withTenant(tenantId, async (tx) => {
    const items = await tx
      .select({ id: orderItems.id, eventId: orderItems.eventId, quantity: orderItems.quantity })
      .from(orderItems)
      .where(and(eq(orderItems.tenantId, tenantId), eq(orderItems.orderId, orderId)))
      .orderBy(asc(orderItems.id));
    const units = items.flatMap(({ id, eventId, quantity }) =>
      Array.from({ length: quantity }, (_, index) => ({ tenantId, orderItemId: id, eventId, unitIndex: index + 1 })),
    );
    return tx.insert(tickets).values(units).onConflictDoNothing().returning({ id: tickets.id });
  });
  logStep("info", "tickets issued", payload, { new_tickets: issued.length });
}
