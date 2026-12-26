import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { seats, ticketTypes } from "./catalog";
import { orderFailureReason, orderStatus, paymentStatus, refundReason } from "./enums";
import { createdAt, currency, id, money, tenantIsolation, timestamptz } from "./shared";
import { tenants, users } from "./tenancy";

export const orders = pgTable(
  "orders",
  {
    tenantId: uuid("tenant_id").notNull().references(() => tenants.id),
    id: id(),
    buyerUserId: uuid("buyer_user_id").references(() => users.id),
    buyerEmail: text("buyer_email").notNull(),
    status: orderStatus("status").notNull().default("PENDING"),
    failureReason: orderFailureReason("failure_reason"),
    totalMinor: money("total_minor").notNull(),
    platformFeeMinor: money("platform_fee_minor").notNull(),
    currency: currency(),
    correlationId: uuid("correlation_id").notNull(),
    /** Generated once per checkout attempt, so a double click cannot create two orders. */
    checkoutKey: uuid("checkout_key").notNull(),
    stripeCheckoutSessionId: text("stripe_checkout_session_id"),
    expiresAt: timestamptz("expires_at").notNull(),
    /** FK to processed_stripe_events, added in the guards migration because the two tables reference each other. */
    confirmedByEventId: text("confirmed_by_event_id"),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "orders_pkey", columns: [t.tenantId, t.id] }),
    uniqueIndex("orders_checkout_key_key").on(t.tenantId, t.checkoutKey),
    // traceOrder
    uniqueIndex("orders_correlation_id_key").on(t.tenantId, t.correlationId),
    // listOrders
    index("orders_created_at_idx").on(t.tenantId, t.createdAt.desc().nullsFirst(), t.id.desc().nullsFirst()),
    // findStuckOrders
    index("orders_pending_expires_at_idx").on(t.tenantId, t.expiresAt).where(sql`${t.status} = 'PENDING'`),
    check("orders_total_positive", sql`${t.totalMinor} > 0`),
    check("orders_fee_range", sql`${t.platformFeeMinor} between 0 and ${t.totalMinor}`),
    check("orders_currency_format", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check("orders_confirmed_by_event", sql`(${t.status} = 'CONFIRMED') = (${t.confirmedByEventId} is not null)`),
    check("orders_failed_has_reason", sql`(${t.status} = 'FAILED') = (${t.failureReason} is not null)`),
    tenantIsolation(),
  ],
);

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
    // Selling a seat twice violates this index. Also serves getTakenSeats.
    uniqueIndex("order_items_active_seat_key")
      .on(t.tenantId, t.eventId, t.seatId)
      .where(sql`${t.seatId} is not null and ${t.releasedAt} is null`),
    // getOrderItems
    index("order_items_order_id_idx").on(t.tenantId, t.orderId),
    check("order_items_quantity", sql`${t.quantity} > 0 and (${t.seatId} is null or ${t.quantity} = 1)`),
    check("order_items_price_positive", sql`${t.unitPriceMinor} > 0`),
    tenantIsolation(),
  ],
);

export const payments = pgTable(
  "payments",
  {
    tenantId: uuid("tenant_id").notNull(),
    id: id(),
    orderId: uuid("order_id").notNull(),
    stripePaymentIntentId: text("stripe_payment_intent_id").notNull(),
    amountMinor: money("amount_minor").notNull(),
    currency: currency(),
    status: paymentStatus("status").notNull(),
    refundReason: refundReason("refund_reason"),
    stripeRefundId: text("stripe_refund_id"),
    correlationId: uuid("correlation_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "payments_pkey", columns: [t.tenantId, t.id] }),
    foreignKey({ name: "payments_order_fk", columns: [t.tenantId, t.orderId], foreignColumns: [orders.tenantId, orders.id] }),
    uniqueIndex("payments_payment_intent_key").on(t.tenantId, t.stripePaymentIntentId),
    // getOrderPayments
    index("payments_order_id_idx").on(t.tenantId, t.orderId),
    // findPendingRefunds
    index("payments_refund_pending_idx").on(t.tenantId, t.createdAt).where(sql`${t.status} = 'REFUND_PENDING'`),
    check("payments_amount_positive", sql`${t.amountMinor} > 0`),
    check("payments_currency_format", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check("payments_refund_has_reason", sql`(${t.status} = 'SUCCEEDED') = (${t.refundReason} is null)`),
    check("payments_refunded_has_id", sql`${t.status} <> 'REFUNDED' or ${t.stripeRefundId} is not null`),
    tenantIsolation(),
  ],
);

export const processedStripeEvents = pgTable(
  "processed_stripe_events",
  {
    tenantId: uuid("tenant_id").notNull().references(() => tenants.id),
    stripeEventId: text("stripe_event_id").notNull(),
    type: text("type").notNull(),
    stripeObjectId: text("stripe_object_id").notNull(),
    orderId: uuid("order_id"),
    correlationId: uuid("correlation_id").notNull(),
    workflowRunId: text("workflow_run_id"),
    receivedAt: timestamptz("received_at").notNull().defaultNow(),
    dispatchedAt: timestamptz("dispatched_at"),
    processedAt: timestamptz("processed_at"),
  },
  (t) => [
    primaryKey({ name: "processed_stripe_events_pkey", columns: [t.tenantId, t.stripeEventId] }),
    foreignKey({ name: "processed_stripe_events_order_fk", columns: [t.tenantId, t.orderId], foreignColumns: [orders.tenantId, orders.id] }),
    // findUnprocessedEvents
    index("processed_stripe_events_unprocessed_idx").on(t.tenantId, t.receivedAt).where(sql`${t.processedAt} is null`),
    // traceStripeEvents
    index("processed_stripe_events_correlation_id_idx").on(t.tenantId, t.correlationId),
    tenantIsolation(),
  ],
);
