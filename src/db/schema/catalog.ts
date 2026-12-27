import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { admissionType, eventStatus } from "./enums";
import { createdAt, currency, id, money, tenantIsolation, timestamptz } from "./shared";
import { tenants } from "./tenancy";

export const events = pgTable(
  "events",
  {
    tenantId: uuid("tenant_id").notNull().references(() => tenants.tenantId),
    id: id(),
    title: text("title").notNull(),
    category: text("category").notNull().default("Other"),
    status: eventStatus("status").notNull().default("DRAFT"),
    startsAt: timestamptz("starts_at").notNull(),
    endsAt: timestamptz("ends_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "events_pkey", columns: [t.tenantId, t.id] }),
    // An event ID alone names its owner: public links carry no tenant. Used by event_owner.
    uniqueIndex("events_id_key").on(t.id),
    // Published events by date.
    index("events_status_starts_at_idx").on(t.tenantId, t.status, t.startsAt),
    check("events_time_order", sql`${t.endsAt} > ${t.startsAt}`),
    tenantIsolation(),
  ],
);

export const ticketTypes = pgTable(
  "ticket_types",
  {
    tenantId: uuid("tenant_id").notNull(),
    eventId: uuid("event_id").notNull(),
    id: id(),
    name: text("name").notNull(),
    admission: admissionType("admission").notNull(),
    priceMinor: money("price_minor").notNull(),
    currency: currency(),
    /** General admission only. Seated types are limited by their seats. */
    capacity: integer("capacity"),
    /** Places held or sold. Maintained only by triggers on order_items. */
    reserved: integer("reserved").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "ticket_types_pkey", columns: [t.tenantId, t.eventId, t.id] }),
    foreignKey({ name: "ticket_types_event_fk", columns: [t.tenantId, t.eventId], foreignColumns: [events.tenantId, events.id] }),
    check("ticket_types_price_positive", sql`${t.priceMinor} > 0`),
    check("ticket_types_currency_format", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check("ticket_types_capacity_for_general", sql`(${t.admission} = 'GENERAL') = (${t.capacity} is not null)`),
    // Overselling general admission violates this constraint.
    check("ticket_types_reserved_range", sql`${t.reserved} >= 0 and ${t.reserved} <= coalesce(${t.capacity}, 0)`),
    tenantIsolation(),
  ],
);

export const seats = pgTable(
  "seats",
  {
    tenantId: uuid("tenant_id").notNull(),
    eventId: uuid("event_id").notNull(),
    id: id(),
    ticketTypeId: uuid("ticket_type_id").notNull(),
    section: text("section").notNull(),
    rowLabel: text("row_label").notNull(),
    seatNumber: text("seat_number").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "seats_pkey", columns: [t.tenantId, t.eventId, t.id] }),
    foreignKey({
      name: "seats_ticket_type_fk",
      columns: [t.tenantId, t.eventId, t.ticketTypeId],
      foreignColumns: [ticketTypes.tenantId, ticketTypes.eventId, ticketTypes.id],
    }),
    uniqueIndex("seats_label_key").on(t.tenantId, t.eventId, t.section, t.rowLabel, t.seatNumber),
    index("seats_ticket_type_id_idx").on(t.tenantId, t.eventId, t.ticketTypeId),
    tenantIsolation(),
  ],
);
