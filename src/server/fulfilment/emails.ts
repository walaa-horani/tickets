import "server-only";
import { WorkflowNonRetryableError } from "@upstash/workflow";
import { and, eq, sql } from "drizzle-orm";
import QRCode from "qrcode";
import { Resend, type CreateEmailOptions } from "resend";
import { withTenant } from "@/db";
import { orders, tenants } from "@/db/schema";
import { formatDateTime, formatMoney } from "@/lib/format";
import { appUrl } from "@/server/app-url";
import { getOrder } from "@/server/orders";
import { signTicket } from "@/server/qr-token";
import { logStep, type FulfilmentPayload } from "./trigger";

/** One email per order with every ticket in it. Skipped when it was sent before. */
export async function sendConfirmation(payload: FulfilmentPayload): Promise<void> {
  const { tenantId, orderId } = payload;
  const [recipient, order] = await Promise.all([readRecipient(payload), getOrder(tenantId, orderId)]);
  if (!order) throw new WorkflowNonRetryableError("order not found");
  if (recipient.sentAt) {
    logStep("info", "confirmation email was already sent", payload);
    return;
  }

  const valid = order.tickets.filter((ticket) => ticket.ticketStatus === "VALID");
  const title = order.items[0]?.eventTitle ?? "your event";
  const link = appUrl(`/orders/${orderId}`);
  // Inline attachments: mail clients block SVG and data URLs.
  const attachments = await Promise.all(
    valid.map(async ({ ticketId }, index) => ({
      content: await QRCode.toBuffer(signTicket(tenantId, ticketId), { errorCorrectionLevel: "M", margin: 4, width: 400 }),
      filename: `ticket-${index + 1}.png`,
      contentType: "image/png",
      contentId: `ticket-${index + 1}`,
    })),
  );
  const details = valid.map((ticket) =>
    [ticket.eventTitle, formatDateTime(ticket.startsAt), ticket.ticketTypeName, ticket.seat ?? `Ticket ${ticket.unitIndex} of ${ticket.quantity}`],
  );
  const html = details
    .map(
      (lines, index) =>
        `<p>${lines.map(escapeHtml).join("<br>")}</p><img src="cid:ticket-${index + 1}" width="200" height="200" alt="QR code for ticket ${index + 1}">`,
    )
    .join("<hr>");

  const emailId = await send(
    {
      from: sender(),
      to: recipient.email,
      subject: `Your tickets for ${oneLine(title)}`,
      html: `<h1>You’re going</h1><p>Show a QR code at the door. Each one admits one person.</p>${html}<p>Total paid: ${escapeHtml(formatMoney(order.totalMinor, order.currency))}</p><p><a href="${escapeHtml(link)}">See your order</a></p><p>${escapeHtml(recipient.tenantName)}</p>`,
      text: `You’re going. Your QR codes: ${link}\n\n${details.map((lines) => lines.join("\n")).join("\n\n")}\n\n${recipient.tenantName}`,
      attachments,
    },
    // By order, not by ticket: ten tickets are still one email.
    `ticket-confirmation/${tenantId}/${orderId}`,
  );
  await withTenant(tenantId, (tx) =>
    tx
      .update(orders)
      .set({ confirmationEmailSentAt: sql`now()` })
      .where(and(eq(orders.tenantId, tenantId), eq(orders.id, orderId))),
  );
  logStep("info", "confirmation email sent", payload, { email_id: emailId, tickets: valid.length });
}

export async function sendRefundNotice(payload: FulfilmentPayload): Promise<void> {
  const { tenantId, orderId } = payload;
  const { email, tenantName, total } = await readRecipient(payload);
  const message = `We could not complete your order, so we refunded your payment of ${total} in full. Your bank may need a few days to show it.`;
  const emailId = await send(
    {
      from: sender(),
      to: email,
      subject: "Your payment was refunded",
      html: `<p>${escapeHtml(message)}</p><p>${escapeHtml(tenantName)}</p>`,
      text: `${message}\n\n${tenantName}`,
    },
    `refund-notice/${tenantId}/${orderId}`,
  );
  logStep("info", "refund email sent", payload, { email_id: emailId });
}

/** Tells the operator about a run in the DLQ. Contains IDs only. */
export async function sendFailureAlert(payload: FulfilmentPayload, workflowRunId: string): Promise<void> {
  const to = process.env.ALERT_EMAIL;
  if (!to) return;
  await send(
    {
      from: sender(),
      to,
      subject: "An order is stuck",
      text: [
        "The order workflow failed after all retries. Fix the cause, then resume the run from the DLQ in the Upstash console.",
        "",
        `Workflow run: ${workflowRunId}`,
        `Order: ${payload.orderId}`,
        `Tenant: ${payload.tenantId}`,
        `Correlation ID: ${payload.correlationId}`,
        `Payment outcome: ${payload.outcome}`,
      ].join("\n"),
    },
    `workflow-failed/${workflowRunId}`,
  );
}

async function readRecipient({ tenantId, orderId }: FulfilmentPayload) {
  const [row] = await withTenant(tenantId, (tx) =>
    tx
      .select({
        email: orders.buyerEmail,
        sentAt: orders.confirmationEmailSentAt,
        totalMinor: orders.totalMinor,
        currency: orders.currency,
        tenantName: tenants.name,
      })
      .from(orders)
      .innerJoin(tenants, eq(tenants.tenantId, orders.tenantId))
      .where(and(eq(orders.tenantId, tenantId), eq(orders.id, orderId))),
  );
  if (!row) throw new WorkflowNonRetryableError("order not found");
  return { ...row, total: formatMoney(row.totalMinor, row.currency) };
}

function sender(): string {
  const from = process.env.EMAIL_FROM;
  if (!from) throw new Error("EMAIL_FROM is not set");
  return from;
}

/** Resend drops a repeat with the same key for 24 hours. */
async function send(email: CreateEmailOptions, idempotencyKey: string): Promise<string> {
  const { data, error } = await new Resend(process.env.RESEND_API_KEY).emails.send(email, { idempotencyKey });
  // The message can contain the buyer's address, so keep only the name.
  if (error) throw new Error(`Resend refused the email: ${error.name}`);
  return data.id;
}

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ENTITIES[character] ?? character);
const oneLine = (value: string) => value.replace(/\s+/g, " ");
