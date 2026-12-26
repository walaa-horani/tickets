import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, inject } from "vitest";
import { createOrder, type OrderLine } from "../../src/db/orders";
import * as schema from "../../src/db/schema";
import { applyStripeEvent, type CheckoutEventType, type CheckoutSessionState, recordStripeEvent } from "../../src/db/stripe-events";
import { createTenantDb } from "../../src/db/with-tenant";

/** Bypasses RLS. For fixtures and for checking what is really stored. */
export const ownerPool = new Pool({ connectionString: inject("urls").owner, max: 5 });
const owner = drizzle(ownerPool, { schema });
const tenantDb = createTenantDb(inject("urls").app);
export const withTenant = tenantDb.withTenant;

afterAll(async () => {
  await Promise.all([ownerPool.end(), tenantDb.close()]);
});

const one = <T>(rows: T[]): T => {
  const [row] = rows;
  if (!row) throw new Error("Expected a row");
  return row;
};

export type Shop = Awaited<ReturnType<typeof createShop>>;

/** A tenant with a published event, 2 seats and general admission. */
export async function createShop({ capacity = 100 } = {}) {
  const tag = randomUUID();
  const [tenant, user] = await Promise.all([
    owner.insert(schema.tenants).values({ slug: `t-${tag}`, name: "Shop", platformFeeBps: 500 }).returning().then(one),
    owner.insert(schema.users).values({ email: `${tag}@example.com`, name: "Staff" }).returning().then(one),
  ]);
  const tenantId = tenant.id;
  const [event] = await Promise.all([
    owner
      .insert(schema.events)
      .values({ tenantId, title: "Concert", status: "PUBLISHED", startsAt: new Date("2030-01-01T18:00Z"), endsAt: new Date("2030-01-01T21:00Z") })
      .returning()
      .then(one),
    owner.insert(schema.memberships).values({ tenantId, userId: user.id, role: "SCANNER" }),
  ]);
  const eventId = event.id;
  const [seated, general] = (await owner
    .insert(schema.ticketTypes)
    .values([
      { tenantId, eventId, name: "Seated", admission: "SEATED", priceMinor: 5000, currency: "EUR" },
      { tenantId, eventId, name: "Standing", admission: "GENERAL", priceMinor: 2000, currency: "EUR", capacity },
    ])
    .returning()) as [typeof schema.ticketTypes.$inferSelect, typeof schema.ticketTypes.$inferSelect];
  const [seat1, seat2] = (await owner
    .insert(schema.seats)
    .values(["1", "2"].map((seatNumber) => ({ tenantId, eventId, ticketTypeId: seated.id, section: "A", rowLabel: "1", seatNumber })))
    .returning()) as [typeof schema.seats.$inferSelect, typeof schema.seats.$inferSelect];

  const seatLine = (seatId: string = seat1.id): OrderLine => ({ eventId, ticketTypeId: seated.id, seatId, quantity: 1 });
  const generalLine = (quantity = 1): OrderLine => ({ eventId, ticketTypeId: general.id, quantity });
  const buy = (lines: OrderLine[], checkoutKey: string = randomUUID()) =>
    createOrder(withTenant, tenantId, { checkoutKey, correlationId: randomUUID(), buyerEmail: "buyer@example.com", lines });

  return { tenantId, userId: user.id, eventId, seated, general, seat1, seat2, seatLine, generalLine, buy };
}

type Order = Awaited<ReturnType<Shop["buy"]>>["order"];

export function paidSession(order: Order, overrides: Partial<CheckoutSessionState> = {}): CheckoutSessionState {
  return { paymentStatus: "paid", paymentIntentId: `pi_${order.id}`, amountTotalMinor: order.totalMinor, currency: "eur", ...overrides };
}

/** Delivers a webhook the way the route and workflow will: record, then apply. */
export async function deliver(
  order: Order,
  type: CheckoutEventType,
  session: CheckoutSessionState = paidSession(order),
  stripeEventId = `evt_${randomUUID()}`,
) {
  await recordStripeEvent(withTenant, order.tenantId, {
    stripeEventId,
    type,
    stripeObjectId: `cs_${order.id}`,
    orderId: order.id,
    correlationId: order.correlationId,
  });
  return applyStripeEvent(withTenant, order.tenantId, stripeEventId, session);
}

/** The order, its payments and its held items, read past RLS. */
export async function inspect(order: Order) {
  const params = [order.tenantId, order.id];
  const [orders, payments, held] = await Promise.all([
    ownerPool.query("select status, failure_reason, confirmed_by_event_id from orders where tenant_id = $1 and id = $2", params),
    ownerPool.query("select status, refund_reason from payments where tenant_id = $1 and order_id = $2 order by created_at", params),
    ownerPool.query("select id from order_items where tenant_id = $1 and order_id = $2 and released_at is null", params),
  ]);
  return { ...orders.rows[0], payments: payments.rows, heldItems: held.rowCount } as {
    status: string;
    failure_reason: string | null;
    confirmed_by_event_id: string | null;
    payments: { status: string; refund_reason: string | null }[];
    heldItems: number;
  };
}

export async function reservedPlaces(shop: Shop): Promise<number> {
  const { rows } = await ownerPool.query("select reserved from ticket_types where tenant_id = $1 and id = $2", [shop.tenantId, shop.general.id]);
  return rows[0].reserved;
}

export async function insertTickets(order: Order, units = 1) {
  await ownerPool.query(
    `insert into tickets (tenant_id, order_item_id, event_id, unit_index, correlation_id)
     select i.tenant_id, i.id, i.event_id, n, $3 from order_items i, generate_series(1, $4::int) n
     where i.tenant_id = $1 and i.order_id = $2`,
    [order.tenantId, order.id, order.correlationId, units],
  );
}
