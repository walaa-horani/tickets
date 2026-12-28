import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { events, seats, ticketTypes } from "./catalog";
import { orderFailureReason, orderStatus, ticketStatus } from "./enums";
import { createdAt, currency, id, money, tenantIsolation, timestamptz } from "./shared";
import { tenants, users } from "./tenancy";

export const orders = pgTable(
  "orders",
  {
    tenantId: uuid("tenant_id").notNull().references(() => tenants.tenantId),
    id: id(),
    /** NULL for guest checkout. */
    buyerUserId: uuid("buyer_user_id"),
    /** The signed-in buyer, whose account lives in another tenant than the order. Both NULL for a guest. */
    buyerAccountTenantId: uuid("buyer_account_tenant_id"),
    buyerAccountUserId: uuid("buyer_account_user_id"),
    buyerEmail: text("buyer_email").notNull(),
    status: orderStatus("status").notNull().default("PENDING"),
    failureReason: orderFailureReason("failure_reason"),
    totalMinor: money("total_minor").notNull(),
    platformFeeMinor: money("platform_fee_minor").notNull(),
    currency: currency(),
    /** Created at Checkout. Follows the order through Stripe, Workflow, QR and email. Immutable. */
    correlationId: uuid("correlation_id").notNull(),
    /** Generated once per checkout attempt, so a double click cannot create two orders. */
    checkoutKey: uuid("checkout_key").notNull(),
    stripeCheckoutSessionId: text("stripe_checkout_session_id"),
    expiresAt: timestamptz("expires_at").notNull(),
    /** Set by a trigger when the status changes, like failedAt. */
    confirmedAt: timestamptz("confirmed_at"),
    failedAt: timestamptz("failed_at"),
    /** Stops a late replay from emailing the buyer again. */
    confirmationEmailSentAt: timestamptz("confirmation_email_sent_at"),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "orders_pkey", columns: [t.tenantId, t.id] }),
    foreignKey({ name: "orders_buyer_fk", columns: [t.tenantId, t.buyerUserId], foreignColumns: [users.tenantId, users.id] }),
    foreignKey({
      name: "orders_buyer_account_fk",
      columns: [t.buyerAccountTenantId, t.buyerAccountUserId],
      foreignColumns: [users.tenantId, users.id],
    }),
    check("orders_buyer_account_complete", sql`(${t.buyerAccountTenantId} is null) = (${t.buyerAccountUserId} is null)`),
    // An order ID alone names its owner, like events_id_key. Used by order_owner.
    uniqueIndex("orders_id_key").on(t.id),
    // One account's orders at every company. Used by buyer_companies.
    index("orders_buyer_account_idx")
      .on(t.buyerAccountTenantId, t.buyerAccountUserId, t.tenantId)
      .where(sql`${t.buyerAccountUserId} is not null`),
    uniqueIndex("orders_correlation_id_key").on(t.tenantId, t.correlationId),
    uniqueIndex("orders_checkout_key_key").on(t.tenantId, t.checkoutKey),
    uniqueIndex("orders_stripe_checkout_session_id_key").on(t.tenantId, t.stripeCheckoutSessionId),
    // Newest orders first.
    index("orders_created_at_idx").on(t.tenantId, t.createdAt.desc().nullsFirst(), t.id.desc().nullsFirst()),
    // One buyer's orders, newest first.
    index("orders_buyer_user_id_idx").on(t.tenantId, t.buyerUserId, t.createdAt.desc().nullsFirst()),
    // Orders whose payment never arrived.
    index("orders_pending_expires_at_idx").on(t.tenantId, t.expiresAt).where(sql`${t.status} = 'PENDING'`),
    check("orders_total_positive", sql`${t.totalMinor} > 0`),
    check("orders_fee_range", sql`${t.platformFeeMinor} between 0 and ${t.totalMinor}`),
    check("orders_currency_format", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check("orders_confirmed_has_time", sql`(${t.status} = 'CONFIRMED') = (${t.confirmedAt} is not null)`),
    check("orders_failed_has_time", sql`(${t.status} = 'FAILED') = (${t.failedAt} is not null)`),
    check("orders_failed_has_reason", sql`(${t.status} = 'FAILED') = (${t.failureReason} is not null)`),
    tenantIsolation(),
  ],
);

/** Prices and names are copies from the time of purchase, so later edits do not change old orders. */
export const orderItems = pgTable(
  "order_items",
  {
    tenantId: uuid("tenant_id").notNull(),
    id: id(),
    orderId: uuid("order_id").notNull(),
    eventId: uuid("event_id").notNull(),
    ticketTypeId: uuid("ticket_type_id").notNull(),
    seatId: uuid("seat_id"),
    quantity: integer("quantity").notNull(),
    unitPriceMinor: money("unit_price_minor").notNull(),
    currency: currency(),
    eventTitle: text("event_title").notNull(),
    ticketTypeName: text("ticket_type_name").notNull(),
    /** NULL while the item holds its seat or places. */
    releasedAt: timestamptz("released_at"),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "order_items_pkey", columns: [t.tenantId, t.id] }),
    foreignKey({ name: "order_items_order_fk", columns: [t.tenantId, t.orderId], foreignColumns: [orders.tenantId, orders.id] }),
    foreignKey({
      name: "order_items_ticket_type_fk",
      columns: [t.tenantId, t.eventId, t.ticketTypeId],
      foreignColumns: [ticketTypes.tenantId, ticketTypes.eventId, ticketTypes.id],
    }),
    foreignKey({
      name: "order_items_seat_fk",
      columns: [t.tenantId, t.eventId, t.seatId],
      foreignColumns: [seats.tenantId, seats.eventId, seats.id],
    }),
    // Selling a seat twice violates this index.
    uniqueIndex("order_items_active_seat_key")
      .on(t.tenantId, t.eventId, t.seatId)
      .where(sql`${t.seatId} is not null and ${t.releasedAt} is null`),
    index("order_items_order_id_idx").on(t.tenantId, t.orderId),
    check("order_items_quantity", sql`${t.quantity} > 0 and (${t.seatId} is null or ${t.quantity} = 1)`),
    check("order_items_price_positive", sql`${t.unitPriceMinor} > 0`),
    tenantIsolation(),
  ],
);

/** One ticket per purchased unit. */
export const tickets = pgTable(
  "tickets",
  {
    tenantId: uuid("tenant_id").notNull(),
    id: id(),
    orderItemId: uuid("order_item_id").notNull(),
    eventId: uuid("event_id").notNull(),
    /** 1 to the item's quantity. */
    unitIndex: integer("unit_index").notNull(),
    status: ticketStatus("status").notNull().default("VALID"),
    /** Set together at the door, once. A trigger keeps them from changing afterwards. */
    checkedInAt: timestamptz("checked_in_at"),
    checkedInBy: uuid("checked_in_by"),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "tickets_pkey", columns: [t.tenantId, t.id] }),
    foreignKey({ name: "tickets_order_item_fk", columns: [t.tenantId, t.orderItemId], foreignColumns: [orderItems.tenantId, orderItems.id] }),
    foreignKey({ name: "tickets_event_fk", columns: [t.tenantId, t.eventId], foreignColumns: [events.tenantId, events.id] }),
    foreignKey({ name: "tickets_checked_in_by_fk", columns: [t.tenantId, t.checkedInBy], foreignColumns: [users.tenantId, users.id] }),
    // A repeated job cannot issue the same ticket twice.
    uniqueIndex("tickets_unit_key").on(t.tenantId, t.orderItemId, t.unitIndex),
    index("tickets_event_id_idx").on(t.tenantId, t.eventId),
    check("tickets_unit_index_positive", sql`${t.unitIndex} > 0`),
    check("tickets_check_in_complete", sql`(${t.checkedInAt} is null) = (${t.checkedInBy} is null)`),
    tenantIsolation(),
  ],
);
