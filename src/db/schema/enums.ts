import { pgEnum } from "drizzle-orm/pg-core";

export const membershipRole = pgEnum("membership_role", ["OWNER", "ADMIN", "STAFF", "SCANNER"]);
export const eventStatus = pgEnum("event_status", ["DRAFT", "PUBLISHED", "CANCELLED"]);
export const admissionType = pgEnum("admission_type", ["SEATED", "GENERAL"]);
export const orderStatus = pgEnum("order_status", ["PENDING", "CONFIRMED", "FAILED"]);
export const orderFailureReason = pgEnum("order_failure_reason", [
  "SESSION_EXPIRED",
  "PAYMENT_FAILED",
  "AMOUNT_MISMATCH",
  "CHECKOUT_NOT_CREATED",
]);
export const paymentStatus = pgEnum("payment_status", [
  "SUCCEEDED",
  "REFUND_PENDING",
  "REFUNDED",
  "REFUND_FAILED",
]);
export const refundReason = pgEnum("refund_reason", [
  "ORDER_ALREADY_FAILED",
  "DUPLICATE_PAYMENT",
  "AMOUNT_MISMATCH",
  "REQUESTED",
]);
export const ticketStatus = pgEnum("ticket_status", ["VALID", "VOID"]);
export const checkInResult = pgEnum("check_in_result", ["ACCEPTED", "ALREADY_USED", "VOID"]);
