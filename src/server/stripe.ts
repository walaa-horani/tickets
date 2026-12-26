import "server-only";
import Stripe from "stripe";
import { appUrl } from "./app-url";

let client: Stripe | undefined;

export function stripe(): Stripe {
  if (!client) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
    client = new Stripe(key, { maxNetworkRetries: 2, timeout: 10_000 });
  }
  return client;
}

export interface PayableOrder {
  tenantId: string;
  id: string;
  correlationId: string;
  stripeAccountId: string;
  buyerEmail: string;
  expiresAt: Date;
  currency: string;
  totalMinor: number;
  platformFeeMinor: number;
  /** All items of an order have the same name and unit price. */
  name: string;
  unitPriceMinor: number;
  quantity: number;
}

/**
 * Opens the payment page on the tenant's own account, so the tenant is paid directly and the platform
 * fee is split off. Every parameter comes from the stored order: Stripe then answers a repeat with the
 * same session.
 */
export function createCheckoutSession(order: PayableOrder) {
  // Stripe does not forward headers, so the trace travels in the metadata.
  const metadata = { tenant_id: order.tenantId, order_id: order.id, correlation_id: order.correlationId };
  return stripe().checkout.sessions.create(
    {
      mode: "payment",
      line_items: [
        {
          quantity: order.quantity,
          price_data: {
            currency: order.currency.toLowerCase(),
            unit_amount: order.unitPriceMinor,
            product_data: { name: order.name },
          },
        },
      ],
      customer_email: order.buyerEmail,
      expires_at: Math.floor(order.expiresAt.getTime() / 1000),
      metadata,
      payment_intent_data: {
        metadata,
        ...(order.platformFeeMinor > 0 && { application_fee_amount: order.platformFeeMinor }),
      },
      success_url: appUrl(`/orders/${order.id}`),
      cancel_url: appUrl("/"),
    },
    { stripeAccount: order.stripeAccountId, idempotencyKey: `checkout:${order.tenantId}:${order.id}` },
  );
}
