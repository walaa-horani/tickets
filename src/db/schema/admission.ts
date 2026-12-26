import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { events } from "./catalog";
import { checkInResult, ticketStatus } from "./enums";
import { orderItems } from "./sales";
import { createdAt, id, tenantIsolation, timestamptz } from "./shared";
import { memberships } from "./tenancy";

export const tickets = pgTable(
  "tickets",
  {
    tenantId: uuid("tenant_id").notNull(),
    id: id(),
    orderItemId: uuid("order_item_id").notNull(),
    eventId: uuid("event_id").notNull(),
    /** 1..quantity of the order item. */
    unitIndex: integer("unit_index").notNull(),
    status: ticketStatus("status").notNull().default("VALID"),
    /** Input to the signed QR token. The token itself is never stored. */
    qrNonce: uuid("qr_nonce").notNull().default(sql`gen_random_uuid()`),
    checkedInAt: timestamptz("checked_in_at"),
    emailedAt: timestamptz("emailed_at"),
    correlationId: uuid("correlation_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "tickets_pkey", columns: [t.tenantId, t.id] }),
    foreignKey({ name: "tickets_order_item_fk", columns: [t.tenantId, t.orderItemId], foreignColumns: [orderItems.tenantId, orderItems.id] }),
    foreignKey({ name: "tickets_event_fk", columns: [t.tenantId, t.eventId], foreignColumns: [events.tenantId, events.id] }),
    // One ticket per purchased unit. Also serves listTicketsForItem.
    uniqueIndex("tickets_unit_key").on(t.tenantId, t.orderItemId, t.unitIndex),
    // listAttendees
    index("tickets_event_id_idx").on(t.tenantId, t.eventId, t.id),
    check("tickets_unit_index_positive", sql`${t.unitIndex} > 0`),
    tenantIsolation(),
  ],
);

export const checkIns = pgTable(
  "check_ins",
  {
    tenantId: uuid("tenant_id").notNull(),
    id: id(),
    ticketId: uuid("ticket_id").notNull(),
    eventId: uuid("event_id").notNull(),
    scannedBy: uuid("scanned_by").notNull(),
    deviceId: text("device_id").notNull(),
    result: checkInResult("result").notNull(),
    scannedAt: timestamptz("scanned_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "check_ins_pkey", columns: [t.tenantId, t.id] }),
    foreignKey({ name: "check_ins_ticket_fk", columns: [t.tenantId, t.ticketId], foreignColumns: [tickets.tenantId, tickets.id] }),
    foreignKey({ name: "check_ins_event_fk", columns: [t.tenantId, t.eventId], foreignColumns: [events.tenantId, events.id] }),
    foreignKey({ name: "check_ins_member_fk", columns: [t.tenantId, t.scannedBy], foreignColumns: [memberships.tenantId, memberships.userId] }),
    uniqueIndex("check_ins_accepted_key").on(t.tenantId, t.ticketId).where(sql`${t.result} = 'ACCEPTED'`),
    // listRecentScans
    index("check_ins_scanned_at_idx").on(t.tenantId, t.eventId, t.scannedAt.desc().nullsFirst()),
    tenantIsolation(),
  ],
);
