/**
 * Creates the search index and fills it with one tenant's events. Safe to repeat.
 *
 *   pnpm search:index <tenantId>
 */
import { asc, eq } from "drizzle-orm";
import { withTenant } from "@/db";
import { events } from "@/db/schema";
import { indexEvents } from "@/server/event-sync";
import { createEventIndex } from "@/server/redis/event-search";

const BATCH = 100;

const tenantId = process.argv[2] ?? process.env.DEV_TENANT_ID;
if (!tenantId) throw new Error("Usage: pnpm search:index <tenantId>");

await createEventIndex();
const rows = await withTenant(tenantId, (tx) =>
  tx.select({ id: events.id }).from(events).where(eq(events.tenantId, tenantId)).orderBy(asc(events.id)),
);
for (let start = 0; start < rows.length; start += BATCH) {
  await indexEvents(tenantId, rows.slice(start, start + BATCH).map((row) => row.id));
}
console.log(`Checked ${rows.length} events. Those on sale are searchable.`);
// The database pool would keep the process open.
process.exit(0);
