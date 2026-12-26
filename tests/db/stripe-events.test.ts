import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createShop, deliver, inspect, insertTickets, ownerPool, paidSession, withTenant } from "./fixtures";

const pendingOrder = async () => {
  const shop = await createShop();
  return (await shop.buy([shop.seatLine()])).order;
};

describe("duplicate and out-of-order webhooks", () => {
  it("applies the same event once when delivered 10 times in parallel", async () => {
    const order = await pendingOrder();
    const eventId = `evt_${randomUUID()}`;
    const results = await Promise.all(
      Array.from({ length: 10 }, () => deliver(order, "checkout.session.completed", paidSession(order), eventId)),
    );
    expect(results.filter((r) => r === "CONFIRMED")).toHaveLength(1);
    expect(results.filter((r) => r === "ALREADY_PROCESSED")).toHaveLength(9);
    expect(await inspect(order)).toMatchObject({
      status: "CONFIRMED",
      confirmed_by_event_id: eventId,
      payments: [{ status: "SUCCEEDED" }],
      heldItems: 1,
    });
  });

  it("records one payment when two different events report it", async () => {
    const order = await pendingOrder();
    const results = await Promise.all([
      deliver(order, "checkout.session.completed"),
      deliver(order, "checkout.session.async_payment_succeeded"),
    ]);
    expect(results.toSorted()).toEqual(["CONFIRMED", "NO_CHANGE"]);
    expect((await inspect(order)).payments).toEqual([{ status: "SUCCEEDED", refund_reason: null }]);
  });

  it("ignores expiry and failure after payment", async () => {
    const order = await pendingOrder();
    await deliver(order, "checkout.session.completed");
    expect(await deliver(order, "checkout.session.expired")).toBe("NO_CHANGE");
    expect(await deliver(order, "checkout.session.async_payment_failed")).toBe("NO_CHANGE");
    expect(await inspect(order)).toMatchObject({ status: "CONFIRMED", heldItems: 1 });
  });

  it("refunds a payment that arrives after FAILED, and never confirms it", async () => {
    const order = await pendingOrder();
    await deliver(order, "checkout.session.expired");
    expect(await deliver(order, "checkout.session.completed")).toBe("REFUND_REQUIRED");
    expect(await deliver(order, "checkout.session.async_payment_succeeded")).toBe("NO_CHANGE");
    expect(await inspect(order)).toMatchObject({
      status: "FAILED",
      failure_reason: "SESSION_EXPIRED",
      payments: [{ status: "REFUND_PENDING", refund_reason: "ORDER_ALREADY_FAILED" }],
    });
  });

  it("ends in one consistent state when expiry and payment race", async () => {
    const order = await pendingOrder();
    await Promise.all([deliver(order, "checkout.session.expired"), deliver(order, "checkout.session.completed")]);
    const { status, payments, heldItems } = await inspect(order);
    expect([
      { status: "CONFIRMED", payment: "SUCCEEDED", heldItems: 1 },
      { status: "FAILED", payment: "REFUND_PENDING", heldItems: 0 },
    ]).toContainEqual({ status, payment: payments[0]?.status, heldItems });
    expect(payments).toHaveLength(1);
  });

  it("refunds a second payment for a confirmed order", async () => {
    const order = await pendingOrder();
    await deliver(order, "checkout.session.completed");
    expect(await deliver(order, "checkout.session.completed", paidSession(order, { paymentIntentId: `pi_${randomUUID()}` }))).toBe("REFUND_REQUIRED");
    expect(await inspect(order)).toMatchObject({
      status: "CONFIRMED",
      payments: [{ status: "SUCCEEDED" }, { status: "REFUND_PENDING", refund_reason: "DUPLICATE_PAYMENT" }],
    });
  });

  it.each([{ amountTotalMinor: 1 }, { currency: "usd" }])("never confirms a mismatched payment: %o", async (mismatch) => {
    const order = await pendingOrder();
    expect(await deliver(order, "checkout.session.completed", paidSession(order, mismatch))).toBe("REFUND_REQUIRED");
    expect(await inspect(order)).toMatchObject({
      status: "FAILED",
      failure_reason: "AMOUNT_MISMATCH",
      payments: [{ status: "REFUND_PENDING" }],
      heldItems: 0,
    });
  });

  it("waits while the session is complete but unpaid, then follows the final result", async () => {
    const order = await pendingOrder();
    const unpaid = paidSession(order, { paymentStatus: "unpaid", paymentIntentId: null });
    expect(await deliver(order, "checkout.session.completed", unpaid)).toBe("NO_CHANGE");
    expect(await inspect(order)).toMatchObject({ status: "PENDING", payments: [], heldItems: 1 });
    expect(await deliver(order, "checkout.session.async_payment_failed", unpaid)).toBe("FAILED");
  });
});

describe("state guards in the database", () => {
  const update = (order: { tenantId: string; id: string }, set: string) =>
    ownerPool.query(`update orders set ${set} where tenant_id = $1 and id = $2`, [order.tenantId, order.id]);

  it("rejects CONFIRMED without a payment event for that order", async () => {
    const [order, other] = await Promise.all([pendingOrder(), pendingOrder()]);
    await deliver(other, "checkout.session.completed");
    const { confirmed_by_event_id: otherEvent } = await inspect(other);
    await expect(update(order, "status = 'CONFIRMED'")).rejects.toThrow("confirmed by a payment event");
    await expect(update(order, `status = 'CONFIRMED', confirmed_by_event_id = '${otherEvent}'`)).rejects.toThrow("confirmed by a payment event");
  });

  it("rejects leaving FAILED or CONFIRMED", async () => {
    const [failed, confirmed] = await Promise.all([pendingOrder(), pendingOrder()]);
    await Promise.all([deliver(failed, "checkout.session.expired"), deliver(confirmed, "checkout.session.completed")]);
    await expect(update(failed, "status = 'PENDING', failure_reason = null")).rejects.toThrow("already FAILED");
    await expect(
      update(confirmed, "status = 'FAILED', confirmed_by_event_id = null, failure_reason = 'PAYMENT_FAILED'"),
    ).rejects.toThrow("already CONFIRMED");
  });

  it("rejects tickets for unpaid orders, extra units and duplicates", async () => {
    const order = await pendingOrder();
    await expect(insertTickets(order)).rejects.toThrow("tickets need a CONFIRMED order");
    await deliver(order, "checkout.session.completed");
    await expect(insertTickets(order, 2)).rejects.toThrow("ticket does not match its order item");
    await insertTickets(order);
    await expect(insertTickets(order)).rejects.toMatchObject({ constraint: "tickets_unit_key" });
  });

  it("does not let the runtime role change amounts or delete orders", async () => {
    const order = await pendingOrder();
    for (const statement of [
      sql`update orders set total_minor = 1`,
      sql`update ticket_types set reserved = 0`,
      sql`delete from orders`,
      sql`delete from payments`,
    ]) {
      await expect(withTenant(order.tenantId, (tx) => tx.execute(statement))).rejects.toMatchObject({ cause: { code: "42501" } });
    }
  });
});
