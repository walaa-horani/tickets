import { pgEnum } from "drizzle-orm/pg-core";

export const userRole = pgEnum("user_role", ["OWNER", "ADMIN", "STAFF", "SCANNER", "CUSTOMER"]);
export const eventStatus = pgEnum("event_status", ["DRAFT", "PUBLISHED", "CANCELLED"]);
export const admissionType = pgEnum("admission_type", ["SEATED", "GENERAL"]);
/** PENDING -> CONFIRMED or PENDING -> FAILED. Both outcomes are final, enforced by a trigger. */
export const orderStatus = pgEnum("order_status", ["PENDING", "CONFIRMED", "FAILED"]);
export const orderFailureReason = pgEnum("order_failure_reason", [
  "SESSION_EXPIRED",
  "PAYMENT_FAILED",
  "AMOUNT_MISMATCH",
  "CHECKOUT_NOT_CREATED",
]);
export const ticketStatus = pgEnum("ticket_status", ["VALID", "VOID"]);
