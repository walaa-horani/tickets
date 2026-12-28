import "server-only";
import { and, eq } from "drizzle-orm";
import { withTenant } from "@/db";
import { orderItems, orders, type orderFailureReason } from "@/db/schema";
import { releaseSeats } from "@/server/redis/seat-lock";

type Reason = (typeof orderFailureReason.enumValues)[number];

/**
 * PENDING to FAILED. A trigger frees the seats and places in the same transaction.
 * Returns false when the order already had an outcome, which stays as it is.
 */
export async function failOrder(tenantId: string, orderId: string, failureReason: Reason): Promise<boolean> {
  const result = await withTenant(tenantId, async (tx) => {
    const [failed] = await tx
      .update(orders)
      .set({ status: "FAILED", failureReason })
      .where(and(eq(orders.tenantId, tenantId), eq(orders.id, orderId), eq(orders.status, "PENDING")))
      .returning({ checkoutKey: orders.checkoutKey });
    const items = await tx
      .select({ eventId: orderItems.eventId, seatId: orderItems.seatId })
      .from(orderItems)
      .where(and(eq(orderItems.tenantId, tenantId), eq(orderItems.orderId, orderId)));
    return { failed, items };
  });
  if (!result.failed) return false;

  // An order covers one event.
  const eventId = result.items[0]?.eventId;
  if (eventId) {
    const seatIds = result.items.flatMap((item) => item.seatId ?? []);
    await releaseSeats(tenantId, eventId, seatIds, result.failed.checkoutKey);
  }
  return true;
}
