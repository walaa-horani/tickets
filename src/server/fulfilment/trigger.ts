import "server-only";
import { Client } from "@upstash/workflow";
import { z } from "zod";
import { appUrl } from "@/server/app-url";
import { log } from "@/server/log";

/** IDs only: QStash stores it, so no personal data. */
export const fulfilmentPayload = z.object({
  orderId: z.uuid(),
  tenantId: z.uuid(),
  correlationId: z.uuid(),
  sessionId: z.string(),
  outcome: z.enum(["paid", "payment_failed", "expired"]),
});
export type FulfilmentPayload = z.infer<typeof fulfilmentPayload>;

/**
 * Starts the workflow for one Stripe event and returns its run ID. While that run is in progress,
 * QStash refuses a second one with the same ID and this throws.
 */
export async function triggerFulfilment(eventId: string, payload: FulfilmentPayload): Promise<string> {
  const { workflowRunId } = await new Client({ token: process.env.QSTASH_TOKEN ?? "" }).trigger({
    url: appUrl("/api/workflows/fulfil-order"),
    workflowRunId: eventId,
    body: payload,
    headers: { "x-correlation-id": payload.correlationId },
    // 5 s, 15 s, 45 s, 135 s, 405 s: rides out about 10 minutes of trouble, then the run goes to the DLQ.
    // QStash refuses the run when the plan allows fewer retries. Its local server allows 5.
    retries: 5,
    retryDelay: "pow(3, retried) * 5000",
    label: `tenant-${payload.tenantId}`,
  });
  return workflowRunId;
}

/** Every step logs through this, so every line has the correlation ID. */
export const logStep = (level: "info" | "error", msg: string, payload: FulfilmentPayload, fields: Record<string, unknown> = {}) =>
  log(level, msg, {
    ...fields,
    tenant_id: payload.tenantId,
    correlation_id: payload.correlationId,
    order_id: payload.orderId,
  });
