import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { SeatTakenError, SoldOutError } from "../../src/db/errors";
import { createShop, deliver, inspect, insertTickets, ownerPool, reservedPlaces, withTenant } from "./fixtures";
import { sql } from "drizzle-orm";

const outcomes = (results: PromiseSettledResult<unknown>[]) => ({
  won: results.filter((r) => r.status === "fulfilled").length,
  errors: results.flatMap((r) => (r.status === "rejected" ? [r.reason] : [])),
});

describe("concurrent purchase", () => {
  it("sells one seat to exactly one of 20 parallel buyers", async () => {
    const shop = await createShop();
    const { won, errors } = outcomes(await Promise.allSettled(Array.from({ length: 20 }, () => shop.buy([shop.seatLine()]))));
    expect(won).toBe(1);
    expect(errors).toHaveLength(19);
    expect(errors.every((e) => e instanceof SeatTakenError)).toBe(true);
    const { rows } = await ownerPool.query("select count(*)::int as n from orders where tenant_id = $1", [shop.tenantId]);
    expect(rows[0].n).toBe(1);
  });

  it("sells exactly 10 of 10 places to 50 parallel buyers", async () => {
    const shop = await createShop({ capacity: 10 });
    const { won, errors } = outcomes(await Promise.allSettled(Array.from({ length: 50 }, () => shop.buy([shop.generalLine()]))));
    expect(won).toBe(10);
    expect(errors.every((e) => e instanceof SoldOutError)).toBe(true);
    expect(await reservedPlaces(shop)).toBe(10);
  });

  it("does not deadlock when buyers list the same seats in opposite order", async () => {
    const shop = await createShop();
    const lines = [shop.seatLine(shop.seat1.id), shop.seatLine(shop.seat2.id)];
    const { won, errors } = outcomes(
      await Promise.allSettled(Array.from({ length: 10 }, (_, i) => shop.buy(i % 2 ? lines : lines.toReversed()))),
    );
    expect(won).toBe(1);
    expect(errors.every((e) => e instanceof SeatTakenError)).toBe(true);
  });

  it("creates one order for a double click", async () => {
    const shop = await createShop();
    const key = randomUUID();
    const results = await Promise.all([shop.buy([shop.generalLine(2)], key), shop.buy([shop.generalLine(2)], key)]);
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(results[0].order.id).toBe(results[1].order.id);
    expect(await reservedPlaces(shop)).toBe(2);
  });
});

describe("holding and releasing", () => {
  it("keeps nothing when one line of an order cannot be held", async () => {
    const shop = await createShop({ capacity: 1 });
    await expect(shop.buy([shop.seatLine(), shop.generalLine(2)])).rejects.toBeInstanceOf(SoldOutError);
    await expect(shop.buy([shop.seatLine(), shop.generalLine(1)])).resolves.toMatchObject({ created: true });
  });

  it("makes seats and places sellable again when the order fails", async () => {
    const shop = await createShop({ capacity: 3 });
    const { order } = await shop.buy([shop.seatLine(), shop.generalLine(3)]);
    await deliver(order, "checkout.session.expired");
    expect(await inspect(order)).toMatchObject({ status: "FAILED", heldItems: 0 });
    expect(await reservedPlaces(shop)).toBe(0);
    await expect(shop.buy([shop.seatLine(), shop.generalLine(3)])).resolves.toMatchObject({ created: true });
  });

  it("makes a refunded seat sellable only after its ticket is void", async () => {
    const shop = await createShop();
    const { order } = await shop.buy([shop.seatLine()]);
    await deliver(order, "checkout.session.completed");
    await insertTickets(order);
    const release = () =>
      withTenant(shop.tenantId, (tx) => tx.execute(sql`update order_items set released_at = now() where order_id = ${order.id}`));

    await expect(release()).rejects.toMatchObject({ cause: { message: "void the tickets before releasing the item" } });
    await withTenant(shop.tenantId, (tx) => tx.execute(sql`update tickets set status = 'VOID'`));
    await release();
    await expect(shop.buy([shop.seatLine()])).resolves.toMatchObject({ created: true });
  });

  it("snapshots the price and fee", async () => {
    const shop = await createShop();
    const { order } = await shop.buy([shop.seatLine(), shop.generalLine(2)]);
    expect(order).toMatchObject({ totalMinor: 9000, platformFeeMinor: 450, currency: "EUR", status: "PENDING" });
    await ownerPool.query("update ticket_types set price_minor = 1 where tenant_id = $1", [shop.tenantId]);
    const { rows } = await ownerPool.query(
      "select sum(unit_price_minor * quantity)::int as total from order_items where tenant_id = $1 and order_id = $2",
      [shop.tenantId, order.id],
    );
    expect(rows[0].total).toBe(9000);
  });
});
