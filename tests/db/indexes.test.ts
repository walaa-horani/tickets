import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

const owner = new Pool({ connectionString: inject("urls").explainOwner, max: 1 });
const app = new Pool({ connectionString: inject("urls").explainApp, max: 4 });

const TENANT = "00000000-0000-0000-0000-000000000001";
const EVENT = "00000001-0000-0000-0000-000000000001";
/** Seeded IDs are derived from numbers: `n` within a tenant, `t` for the tenant. */
const uuid = (n: string, t: string) => `(lpad(to_hex(${n}), 8, '0') || '-0000-0000-0000-' || lpad(to_hex(${t}), 12, '0'))::uuid`;

/** 20 tenants, each with 20 events and 500 orders. Almost all of them are finished, as in real life. */
const SEED = `
  begin;
  alter table orders disable trigger user;
  alter table order_items disable trigger user;
  alter table tickets disable trigger user;
  insert into tenants (id, slug, name, stripe_account_id) select ${uuid("0", "t")}, 't-' || t, 't', 'acct_' || t from generate_series(1, 20) t;
  insert into users (id, email, name) select ${uuid("0", "u")}, 'u' || u || '@example.com', 'u' from generate_series(1, 2000) u;
  insert into memberships (tenant_id, user_id, role) select ${uuid("0", "1 + u % 20")}, ${uuid("0", "u")}, 'STAFF' from generate_series(1, 2000) u;
  insert into events (tenant_id, id, title, status, starts_at, ends_at)
    select ${uuid("0", "t")}, ${uuid("n", "t")}, 'e', (array['DRAFT','PUBLISHED','CANCELLED'])[1 + n % 3]::event_status, now() + n * interval '1 day', now() + (n + 1) * interval '1 day'
    from generate_series(1, 20) t, generate_series(1, 20) n;
  insert into ticket_types (tenant_id, event_id, id, name, admission, price_minor, currency)
    select tenant_id, id, id, 'x', 'SEATED', 100, 'EUR' from events;
  insert into seats (tenant_id, event_id, id, ticket_type_id, section, row_label, seat_number)
    select ${uuid("0", "t")}, ${uuid("1 + n % 20", "t")}, ${uuid("n", "t")}, ${uuid("1 + n % 20", "t")}, 'A', '1', n::text
    from generate_series(1, 20) t, generate_series(1, 500) n;
  insert into orders (tenant_id, id, buyer_email, status, failure_reason, total_minor, platform_fee_minor, currency, correlation_id, checkout_key, expires_at, created_at)
    select ${uuid("0", "t")}, ${uuid("n", "t")}, 'b@example.com', (case when n % 50 = 0 then 'PENDING' else 'FAILED' end)::order_status,
      (case when n % 50 <> 0 then 'SESSION_EXPIRED' end)::order_failure_reason, 100, 0, 'EUR', ${uuid("n", "t")}, ${uuid("n", "t")},
      now() - n * interval '1 minute', now() - n * interval '1 minute'
    from generate_series(1, 20) t, generate_series(1, 500) n;
  insert into order_items (tenant_id, id, order_id, event_id, ticket_type_id, seat_id, quantity, unit_price_minor, currency, event_title, ticket_type_name)
    select tenant_id, id, id, event_id, ticket_type_id, id, 1, 100, 'EUR', 'e', 'x' from seats;
  insert into payments (tenant_id, order_id, stripe_payment_intent_id, amount_minor, currency, status, refund_reason, correlation_id, created_at)
    select tenant_id, id, 'pi_' || id, 100, 'EUR', (case when status = 'PENDING' then 'REFUND_PENDING' else 'SUCCEEDED' end)::payment_status,
      (case when status = 'PENDING' then 'REQUESTED' end)::refund_reason, correlation_id, created_at from orders;
  insert into tickets (tenant_id, id, order_item_id, event_id, unit_index, correlation_id)
    select tenant_id, id, id, event_id, 1, id from order_items;
  insert into check_ins (tenant_id, ticket_id, event_id, scanned_by, device_id, result, scanned_at)
    select tenant_id, id, event_id, (select user_id from memberships m where m.tenant_id = t.tenant_id limit 1), 'd', 'ACCEPTED', now() from tickets t;
  insert into processed_stripe_events (tenant_id, stripe_event_id, type, stripe_object_id, order_id, correlation_id, received_at, processed_at)
    select tenant_id, 'evt_' || id, 'checkout.session.expired', 'cs', id, correlation_id, created_at, case when status <> 'PENDING' then now() end from orders;
  alter table orders enable trigger user;
  alter table order_items enable trigger user;
  alter table tickets enable trigger user;
  commit;
  analyze;`;

beforeAll(async () => {
  await owner.query(SEED);
});
afterAll(async () => {
  await Promise.all([owner.end(), app.end()]);
});

interface PlanNode {
  "Node Type": string;
  "Index Name"?: string;
  Plans?: PlanNode[];
}
const flatten = (node: PlanNode): PlanNode[] => [node, ...(node.Plans ?? []).flatMap(flatten)];

async function explain(client: { query: Pool["query"] }, query: string) {
  const { rows } = await client.query(`explain (format json) ${query}`);
  return flatten(rows[0]["QUERY PLAN"][0].Plan);
}

/** Plans the query as app_user, so the row level security filter is included. */
async function explainAsTenant(query: string) {
  const client = await app.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('app.tenant_id', $1, true)", [TENANT]);
    return await explain(client, query);
  } finally {
    await client.query("rollback");
    client.release();
  }
}

const T = `tenant_id = '${TENANT}'`;
const E = `event_id = '${EVENT}'`;
const TENANT_QUERIES: [name: string, index: string, query: string][] = [
  ["getOrder", "orders_pkey", `select * from orders where ${T} and id = '${EVENT}'`],
  ["getEvent", "events_pkey", `select * from events where ${T} and id = '${EVENT}'`],
  ["scanTicket", "tickets_pkey", `update tickets set checked_in_at = now() where ${T} and id = '${EVENT}' and checked_in_at is null`],
  ["listTicketTypesForEvent", "ticket_types_pkey", `select * from ticket_types where ${T} and ${E}`],
  ["findSeatByLabel", "seats_label_key", `select id from seats where ${T} and ${E} and section = 'A' and row_label = '1' and seat_number = '20'`],
  ["getTakenSeats", "order_items_active_seat_key", `select seat_id from order_items where ${T} and ${E} and seat_id is not null and released_at is null`],
  ["createOrder", "orders_checkout_key_key", `select * from orders where ${T} and checkout_key = '${EVENT}'`],
  ["traceOrder", "orders_correlation_id_key", `select * from orders where ${T} and correlation_id = '${EVENT}'`],
  ["recordPayment", "payments_payment_intent_key", `select * from payments where ${T} and stripe_payment_intent_id = 'pi_x'`],
  ["listTicketsForItem", "tickets_unit_key", `select * from tickets where ${T} and order_item_id = '${EVENT}' order by unit_index`],
  ["getAcceptedScan", "check_ins_accepted_key", `select * from check_ins where ${T} and ticket_id = '${EVENT}' and result = 'ACCEPTED'`],
  ["recordStripeEvent", "processed_stripe_events_pkey", `select * from processed_stripe_events where ${T} and stripe_event_id = 'evt_x'`],
  ["listPublishedEvents", "events_status_starts_at_idx", `select * from events where ${T} and status = 'PUBLISHED' order by starts_at limit 5`],
  ["listOrders", "orders_created_at_idx", `select * from orders where ${T} order by created_at desc, id desc limit 20`],
  ["findStuckOrders", "orders_pending_expires_at_idx", `select id from orders where ${T} and status = 'PENDING' and expires_at < now() - interval '5 minutes' order by expires_at limit 100`],
  ["getOrderItems", "order_items_order_id_idx", `select * from order_items where ${T} and order_id = '${EVENT}'`],
  ["getOrderPayments", "payments_order_id_idx", `select * from payments where ${T} and order_id = '${EVENT}'`],
  ["findPendingRefunds", "payments_refund_pending_idx", `select id from payments where ${T} and status = 'REFUND_PENDING' order by created_at limit 100`],
  ["listAttendees", "tickets_event_id_idx", `select * from tickets where ${T} and ${E} order by id limit 20`],
  ["listRecentScans", "check_ins_scanned_at_idx", `select * from check_ins where ${T} and ${E} order by scanned_at desc limit 20`],
  ["findUnprocessedEvents", "processed_stripe_events_unprocessed_idx", `select stripe_event_id from processed_stripe_events where ${T} and processed_at is null order by received_at limit 100`],
  ["traceStripeEvents", "processed_stripe_events_correlation_id_idx", `select * from processed_stripe_events where ${T} and correlation_id = '${EVENT}'`],
];
/** Run before a tenant is known. */
const SYSTEM_QUERIES: typeof TENANT_QUERIES = [
  ["listTenantsForUser", "memberships_user_id_idx", `select tenant_id from memberships where user_id = '${TENANT}'`],
  ["getUserByEmail", "users_email_key", "select id from users where email = 'u1@example.com'"],
];

describe("indexes", () => {
  it.each(TENANT_QUERIES)("%s uses %s", async (_name, index, query) => {
    const plan = await explainAsTenant(query);
    expect(plan.map((n) => n["Index Name"])).toContain(index);
    expect(plan.map((n) => n["Node Type"])).not.toContain("Seq Scan");
  });

  it.each(SYSTEM_QUERIES)("%s uses %s", async (_name, index, query) => {
    const plan = await explain(owner, query);
    expect(plan.map((n) => n["Index Name"])).toContain(index);
  });
});
