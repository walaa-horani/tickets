/**
 * Demo data for a local database. Connects as the table owner (DATABASE_MIGRATION_URL).
 *
 *   pnpm demo:seed                          creates one tenant with events and one user per role,
 *                                           prints DEV_TENANT_ID and the users' shared password
 *   pnpm demo:settle <orderId> confirm      stands in for the Stripe webhook and Workflow
 *   pnpm demo:settle <orderId> fail
 */
import { randomBytes } from "node:crypto";
import { Client } from "pg";
import { hashPassword } from "../src/lib/password.ts";

const url = process.env.DATABASE_MIGRATION_URL;
if (!url) throw new Error("DATABASE_MIGRATION_URL is not set");
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)) {
  throw new Error("Refusing to run: DATABASE_MIGRATION_URL is not a local database");
}

const [command, orderId, outcome] = process.argv.slice(2);
const db = new Client({ connectionString: url });
await db.connect();
try {
  await db.query("begin");
  if (command === "seed") await seed();
  else if (command === "settle" && orderId && (outcome === "confirm" || outcome === "fail")) await settle(orderId, outcome);
  else throw new Error("Usage: demo.ts seed | settle <orderId> confirm|fail");
  await db.query("commit");
} finally {
  await db.end();
}

async function scopeToTenant(tenantId: string) {
  await db.query("select set_config('app.tenant_id', $1, true)", [tenantId]);
}

async function seed() {
  const { rows } = await db.query<{ id: string }>("select uuidv7() as id");
  const tenantId = rows[0]?.id;
  if (!tenantId) throw new Error("no tenant id");
  await scopeToTenant(tenantId);
  await db.query("insert into tenants (tenant_id, slug, name, platform_fee_bps) values ($1, $2, 'Harbour Hall', 250)", [
    tenantId,
    `harbour-hall-${tenantId.slice(-6)}`,
  ]);
  const events: [title: string, category: string, days: number, status: string, types: [name: string, price: number, capacity: number][]][] = [
    ["Night Market Orchestra", "Concert", 12, "PUBLISHED", [["Standing", 3200, 400], ["Balcony", 5400, 80]]],
    ["Letters to the Sea: a reading", "Literature", 19, "PUBLISHED", [["General admission", 1200, 60]]],
    ["Harbour Jazz Weekend", "Festival", 33, "PUBLISHED", [["Day pass", 4500, 250], ["Weekend pass", 7900, 120]]],
    ["Late Film Club", "Film", 41, "PUBLISHED", [["General admission", 900, 2]]],
    ["Spring Ceramics Fair", "Fair", 75, "DRAFT", [["Entry", 600, 500]]],
  ];
  for (const [title, category, days, status, types] of events) {
    const event = await db.query<{ id: string }>(
      `insert into events (tenant_id, title, category, status, starts_at, ends_at)
       values ($1, $2, $3, $4, date_trunc('day', now()) + make_interval(days => $5, hours => 19), date_trunc('day', now()) + make_interval(days => $5, hours => 22))
       returning id`,
      [tenantId, title, category, status, days],
    );
    for (const [name, price, capacity] of types) {
      await db.query(
        `insert into ticket_types (tenant_id, event_id, name, admission, price_minor, currency, capacity)
         values ($1, $2, $3, 'GENERAL', $4, 'EUR', $5)`,
        [tenantId, event.rows[0]?.id, name, price, capacity],
      );
    }
  }
  await seedSeats(tenantId);
  const password = randomBytes(9).toString("base64url");
  for (const role of ["OWNER", "ADMIN", "STAFF", "SCANNER", "CUSTOMER"]) {
    const name = role.toLowerCase();
    const user = await db.query<{ id: string }>(
      "insert into users (tenant_id, email, name, role) values ($1, $2, $3, $4) returning id",
      [tenantId, `${name}@example.com`, `Demo ${name}`, role],
    );
    await db.query("insert into user_passwords (tenant_id, user_id, password_hash) values ($1, $2, $3)", [
      tenantId,
      user.rows[0]?.id,
      await hashPassword(password),
    ]);
  }
  console.log(`DEV_TENANT_ID=${tenantId}`);
  console.log(`Sign in as owner@, admin@, staff@, scanner@ or customer@example.com with password ${password}`);
}

/** A small theatre: the only way to get seats until organizers can create them. */
async function seedSeats(tenantId: string) {
  const event = await db.query<{ id: string }>(
    `insert into events (tenant_id, title, category, status, starts_at, ends_at)
     values ($1, 'The Lighthouse Keeper', 'Theatre', 'PUBLISHED', date_trunc('day', now()) + interval '26 days 19 hours', date_trunc('day', now()) + interval '26 days 22 hours')
     returning id`,
    [tenantId],
  );
  const eventId = event.rows[0]?.id;
  const sections: [name: string, price: number, rows: number, seatsPerRow: number][] = [
    ["Stalls", 4200, 5, 12],
    ["Circle", 2800, 3, 14],
  ];
  for (const [section, price, rows, seatsPerRow] of sections) {
    const type = await db.query<{ id: string }>(
      `insert into ticket_types (tenant_id, event_id, name, admission, price_minor, currency)
       values ($1, $2, $3, 'SEATED', $4, 'EUR') returning id`,
      [tenantId, eventId, section, price],
    );
    await db.query(
      `insert into seats (tenant_id, event_id, ticket_type_id, section, row_label, seat_number)
       select $1, $2, $3, $4, chr(64 + r), n::text from generate_series(1, $5::int) r, generate_series(1, $6::int) n`,
      [tenantId, eventId, type.rows[0]?.id, section, rows, seatsPerRow],
    );
  }
}

async function settle(id: string, result: "confirm" | "fail") {
  const tenantId = process.env.DEV_TENANT_ID;
  if (!tenantId) throw new Error("DEV_TENANT_ID is not set");
  await scopeToTenant(tenantId);
  const update =
    result === "confirm"
      ? "update orders set status = 'CONFIRMED' where tenant_id = $1 and id = $2 and status = 'PENDING'"
      : "update orders set status = 'FAILED', failure_reason = 'PAYMENT_FAILED' where tenant_id = $1 and id = $2 and status = 'PENDING'";
  const { rowCount } = await db.query(update, [tenantId, id]);
  if (rowCount !== 1) throw new Error("No PENDING order with that ID");
  if (result === "confirm") {
    await db.query(
      `insert into tickets (tenant_id, order_item_id, event_id, unit_index)
       select tenant_id, id, event_id, generate_series(1, quantity) from order_items where tenant_id = $1 and order_id = $2`,
      [tenantId, id],
    );
  }
  console.log(`Order ${id}: ${result === "confirm" ? "CONFIRMED" : "FAILED"}`);
}
