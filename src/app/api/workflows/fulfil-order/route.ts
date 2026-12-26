import { serve } from "@upstash/workflow/nextjs";
import { confirmOrder, refundPayment } from "@/server/fulfilment/confirm-order";
import { sendConfirmation, sendFailureAlert, sendRefundNotice } from "@/server/fulfilment/emails";
import { failOrder } from "@/server/fulfilment/fail-order";
import { issueTickets } from "@/server/fulfilment/issue-tickets";
import { fulfilmentPayload, logStep, type FulfilmentPayload } from "@/server/fulfilment/trigger";

/**
 * Finishes an order after Stripe's webhook. Each step is its own request with its own retries, so the
 * run has no time limit, and every step is safe to repeat. Retries are set in triggerFulfilment.
 */
export const { POST } = serve<FulfilmentPayload>(
  async (context) => {
    const payload = context.requestPayload;

    if (payload.outcome !== "paid") {
      await context.run("fail-order", async () => {
        const failed = await failOrder(
          payload.tenantId,
          payload.orderId,
          payload.outcome === "expired" ? "SESSION_EXPIRED" : "PAYMENT_FAILED",
        );
        logStep("info", failed ? "order failed, tickets released" : "order already had an outcome", payload, { outcome: payload.outcome });
      });
      return;
    }

    const confirmed = await context.run("confirm-order", () => confirmOrder(payload));
    if (confirmed) {
      await context.run("issue-tickets", () => issueTickets(payload));
      await context.run("send-confirmation", () => sendConfirmation(payload));
    } else {
      await context.run("refund-payment", () => refundPayment(payload));
      await context.run("send-refund-notice", () => sendRefundNotice(payload));
    }
  },
  {
    schema: fulfilmentPayload,
    baseUrl: process.env.APP_URL,
    // Runs once the retries are used up. The run waits in the DLQ: fix the cause, then resume it there.
    // The order is left alone, because the buyer may have paid.
    failureFunction: async ({ context, failStatus }) => {
      const payload = context.requestPayload;
      logStep("error", "workflow failed, waiting in the DLQ", payload, {
        alert: true,
        workflow_run_id: context.workflowRunId,
        fail_status: failStatus,
        outcome: payload.outcome,
      });
      await sendFailureAlert(payload, context.workflowRunId);
    },
  },
);
