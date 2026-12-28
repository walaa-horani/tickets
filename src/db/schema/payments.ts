import { sql } from "drizzle-orm";
import { check, foreignKey, index, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { orders } from "./sales";
import { createdAt, tenantIsolation, timestamptz } from "./shared";

/** Verified Stripe events about an order. Stripe may deliver an event many times; it starts one workflow. */
export const stripeEvents = pgTable(
  "stripe_events",
  {
    tenantId: uuid("tenant_id").notNull(),
    /** Stripe's own ID, `evt_...`. */
    eventId: text("event_id").notNull(),
    type: text("type").notNull(),
    orderId: uuid("order_id").notNull(),
    /** NULL until the workflow was started, like dispatchedAt. */
    workflowRunId: text("workflow_run_id"),
    dispatchedAt: timestamptz("dispatched_at"),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "stripe_events_pkey", columns: [t.tenantId, t.eventId] }),
    foreignKey({ name: "stripe_events_order_fk", columns: [t.tenantId, t.orderId], foreignColumns: [orders.tenantId, orders.id] }),
    index("stripe_events_order_id_idx").on(t.tenantId, t.orderId),
    check("stripe_events_dispatched_has_run", sql`(${t.dispatchedAt} is null) = (${t.workflowRunId} is null)`),
    tenantIsolation(),
  ],
);
