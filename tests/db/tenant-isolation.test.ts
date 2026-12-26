import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { Client } from "pg";
import { beforeAll, describe, expect, inject, it } from "vitest";
import { createTenantDb } from "../../src/db/with-tenant";
import { createShop, deliver, insertTickets, ownerPool, type Shop, withTenant } from "./fixtures";

/** A column app_user may update, per tenant table. null: rows are never updated. */
const UPDATABLE: Record<string, string | null> = {
  memberships: "disabled_at",
  events: "title",
  ticket_types: "name",
  seats: "section",
  orders: "stripe_checkout_session_id",
  order_items: "released_at",
  payments: "stripe_refund_id",
  tickets: "emailed_at",
  check_ins: null,
  processed_stripe_events: "workflow_run_id",
};
const TENANT_TABLES = Object.keys(UPDATABLE);

let a: Shop;
let b: Shop;
let pendingOrderOfB: string;

/** Puts at least one row in every tenant table. */
async function populate(shop: Shop) {
  const { order } = await shop.buy([shop.generalLine(2)]);
  await deliver(order, "checkout.session.completed");
  await insertTickets(order, 1);
  await ownerPool.query(
    `insert into check_ins (tenant_id, ticket_id, event_id, scanned_by, device_id, result)
     select tenant_id, id, event_id, $2, 'gate-1', 'ACCEPTED' from tickets where tenant_id = $1`,
    [shop.tenantId, shop.userId],
  );
  return (await shop.buy([shop.generalLine()])).order.id;
}

beforeAll(async () => {
  [a, b] = await Promise.all([createShop(), createShop()]);
  [, pendingOrderOfB] = await Promise.all([populate(a), populate(b)]);
});

describe("row level security", () => {
  it("covers every table that has a tenant_id, with RLS forced", async () => {
    const { rows } = await ownerPool.query(`
      select c.relname, c.relrowsecurity and c.relforcerowsecurity as forced
      from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id'
      where c.relkind in ('r', 'p') and c.relnamespace = 'public'::regnamespace`);
    expect(rows.map((r) => r.relname).toSorted()).toEqual(TENANT_TABLES.toSorted());
    expect(rows.filter((r) => !r.forced)).toEqual([]);
  });

  it.each(TENANT_TABLES)("hides other tenants' %s", async (table) => {
    const { rows } = await withTenant(a.tenantId, (tx) =>
      tx.execute<{ own: number; foreign: number }>(sql`
        select count(*) filter (where tenant_id = ${a.tenantId})::int as own,
               count(*) filter (where tenant_id <> ${a.tenantId})::int as foreign
        from ${sql.identifier(table)}`),
    );
    expect(rows[0]?.own).toBeGreaterThan(0);
    expect(rows[0]?.foreign).toBe(0);
  });

  it.each(TENANT_TABLES.filter((t) => UPDATABLE[t]))("cannot update other tenants' %s", async (table) => {
    const column = sql.identifier(UPDATABLE[table] ?? "");
    const result = await withTenant(a.tenantId, (tx) =>
      tx.execute(sql`update ${sql.identifier(table)} set ${column} = ${column} where tenant_id = ${b.tenantId}`),
    );
    expect(result.rowCount).toBe(0);
  });

  it.each(TENANT_TABLES)("cannot insert %s for another tenant", async (table) => {
    // A copy of one of B's rows, adjusted so that only row level security can reject it.
    const overrides: Record<string, object> = {
      orders: { status: "PENDING", confirmed_by_event_id: null, failure_reason: null },
      order_items: { order_id: pendingOrderOfB },
    };
    const { rows } = await ownerPool.query(`select to_jsonb(t) as row from ${table} t where tenant_id = $1 limit 1`, [b.tenantId]);
    const row = JSON.stringify({ ...rows[0].row, ...(table === "processed_stripe_events" || table === "memberships" ? {} : { id: randomUUID() }), ...overrides[table] });
    const attempt = withTenant(a.tenantId, (tx) =>
      tx.execute(sql`insert into ${sql.identifier(table)}
        select * from jsonb_populate_record(null::${sql.identifier(table)}, ${row}::jsonb)`),
    );
    await expect(attempt).rejects.toMatchObject({ cause: { message: expect.stringContaining("row-level security") } });
  });

  it("shows only the current tenant and its members", async () => {
    const { rows } = await withTenant(a.tenantId, (tx) =>
      tx.execute(sql`select (select array_agg(id) from tenants) as tenants, (select array_agg(id) from users) as users`),
    );
    expect(rows[0]).toEqual({ tenants: [a.tenantId], users: [a.userId] });
  });

  it("does not sell another tenant's tickets", async () => {
    await expect(a.buy([b.seatLine()])).rejects.toThrow("not on sale");
  });
});

describe("tenant context", () => {
  it("shows nothing without a tenant, including on a connection that just had one", async () => {
    const client = new Client({ connectionString: inject("urls").app });
    await client.connect();
    try {
      const count = async () => (await client.query("select count(*)::int as n from orders")).rows[0].n;
      expect(await count()).toBe(0);
      await client.query("begin");
      await client.query("select set_config('app.tenant_id', $1, true)", [a.tenantId]);
      expect(await count()).toBeGreaterThan(0);
      await client.query("commit");
      expect(await count()).toBe(0);
    } finally {
      await client.end();
    }
  });

  it("keeps parallel tenants apart on a shared pool", async () => {
    const seen = await Promise.all(
      Array.from({ length: 40 }, async (_, i) => {
        const tenantId = i % 2 ? a.tenantId : b.tenantId;
        const { rows } = await withTenant(tenantId, (tx) => tx.execute(sql`select distinct tenant_id from orders`));
        return rows.length === 1 && rows[0]?.tenant_id === tenantId;
      }),
    );
    expect(seen.every(Boolean)).toBe(true);
  });

  it("refuses a database role that bypasses RLS", async () => {
    const db = createTenantDb(inject("urls").owner);
    try {
      await expect(db.withTenant(a.tenantId, async () => "ran")).rejects.toThrow("cannot bypass row level security");
    } finally {
      await db.close();
    }
  });
});

describe("foreign keys, checked with a role that bypasses RLS", () => {
  it("includes tenant_id in every foreign key between tenant tables", async () => {
    const { rows } = await ownerPool.query(`
      select conname from pg_constraint c
      where contype = 'f' and connamespace = 'public'::regnamespace
        and exists (select 1 from pg_attribute where attrelid = c.conrelid and attname = 'tenant_id')
        and exists (select 1 from pg_attribute where attrelid = c.confrelid and attname = 'tenant_id')
        and not exists (
          select 1 from unnest(c.conkey, c.confkey) k(src, dst)
          join pg_attribute s on s.attrelid = c.conrelid and s.attnum = k.src and s.attname = 'tenant_id'
          join pg_attribute d on d.attrelid = c.confrelid and d.attnum = k.dst and d.attname = 'tenant_id')`);
    expect(rows).toEqual([]);
  });

  it("rejects references to another tenant's rows", async () => {
    const { order } = await a.buy([a.generalLine()]);
    const { rows } = await ownerPool.query("select id from tickets where tenant_id = $1", [b.tenantId]);
    const item = `insert into order_items (tenant_id, order_id, event_id, ticket_type_id, quantity, unit_price_minor, currency, event_title, ticket_type_name)
                  values ($1, $2, $3, $4, 1, 100, 'EUR', 'x', 'x')`;
    const attempts: [string, string, unknown[]][] = [
      ["order_items_order_fk", item, [a.tenantId, pendingOrderOfB, a.eventId, a.general.id]],
      ["order_items_ticket_type_fk", item, [a.tenantId, order.id, b.eventId, b.general.id]],
      [
        "ticket_types_event_fk",
        "insert into ticket_types (tenant_id, event_id, name, admission, price_minor, currency) values ($1, $2, 'x', 'SEATED', 1, 'EUR')",
        [a.tenantId, b.eventId],
      ],
      [
        "payments_order_fk",
        "insert into payments (tenant_id, order_id, stripe_payment_intent_id, amount_minor, currency, status, correlation_id) values ($1, $2, 'pi_x', 1, 'EUR', 'SUCCEEDED', $2)",
        [a.tenantId, pendingOrderOfB],
      ],
      [
        "check_ins_ticket_fk",
        "insert into check_ins (tenant_id, ticket_id, event_id, scanned_by, device_id, result) values ($1, $2, $3, $4, 'x', 'VOID')",
        [a.tenantId, rows[0].id, a.eventId, a.userId],
      ],
    ];
    for (const [constraint, statement, params] of attempts) {
      await expect(ownerPool.query(statement, params), constraint).rejects.toMatchObject({ code: "23503", constraint });
    }
  });
});
