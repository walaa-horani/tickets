import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { Suspense } from "react";
import { z } from "zod";
import { AutoRefresh } from "@/components/auto-refresh";
import { CorrelationBadge } from "@/components/correlation-badge";
import { OrderProgress } from "@/components/order-progress";
import { Organizer, SiteHeader, Skeleton } from "@/components/site-header";
import { StatusBadge } from "@/components/status-badge";
import { formatDateTime, formatMoney } from "@/lib/format";
import { findOrder } from "@/server/marketplace";
import { signTicket } from "@/server/qr-token";

// The URL gives access to the tickets, so keep it out of search engines and referrers.
export const metadata: Metadata = { title: "Your order", robots: { index: false }, referrer: "no-referrer" };

type Props = PageProps<"/orders/[orderId]">;
type Order = NonNullable<Awaited<ReturnType<typeof findOrder>>>["order"];

export default function OrderPage({ params }: Props) {
  return (
    <>
      <SiteHeader href="/" />
      <main className="mx-auto max-w-3xl px-5 py-10 sm:py-14">
        <Suspense fallback={<Skeleton className="h-96" />}>
          <OrderDetails params={params} />
        </Suspense>
      </main>
    </>
  );
}

const FAILURE = {
  SESSION_EXPIRED: "The time to pay ran out, so your tickets were released.",
  PAYMENT_FAILED: "Your payment was declined, so your tickets were released.",
  AMOUNT_MISMATCH: "The amount paid did not match the order, so it was stopped.",
  CHECKOUT_NOT_CREATED: "We could not open the payment page, so your tickets were released.",
};

async function OrderDetails({ params }: { params: Props["params"] }) {
  const { orderId } = await params;
  const found = z.uuid().safeParse(orderId).success ? await findOrder(orderId) : undefined;
  if (!found) notFound();
  const { tenantId, order } = found;

  const expected = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const ready = order.status === "CONFIRMED" && order.tickets.length >= expected;
  const { title, detail } = describe(order, ready);

  return (
    <>
      {!ready && order.status !== "FAILED" && <AutoRefresh seconds={2} />}
      <Organizer tenantId={tenantId} />
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge status={order.status} />
        <CorrelationBadge id={order.correlationId} />
      </div>
      <div role="status" className="mt-4">
        <h1 className="text-4xl font-bold sm:text-5xl">{title}</h1>
        <p className="mt-3 max-w-prose text-lg text-muted">{detail}</p>
      </div>

      {order.status !== "FAILED" && <OrderProgress confirmed={order.status === "CONFIRMED"} ready={ready} />}

      <dl className="mt-10 divide-y divide-line border-y border-line">
        {order.items.map((item) => (
          <div key={item.itemId} className="flex justify-between gap-6 py-4">
            <dt>
              <span className="font-semibold">{item.eventTitle}</span>
              <span className="block text-muted">{formatDateTime(item.startsAt)}</span>
            </dt>
            <dd className="text-right">
              {item.quantity} × {item.ticketTypeName}
              {item.seat && <span className="block text-muted">{item.seat}</span>}
            </dd>
          </div>
        ))}
        <div className="flex justify-between gap-6 py-4 text-lg font-bold">
          <dt>Total</dt>
          <dd className="tabular-nums">{formatMoney(order.totalMinor, order.currency)}</dd>
        </div>
      </dl>

      {order.tickets.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-4 text-2xl font-bold">Tickets</h2>
          <ul className="space-y-5">
            {order.tickets.map((ticket) => (
              <Ticket key={ticket.ticketId} ticket={ticket} tenantId={tenantId} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function describe(order: Order, ready: boolean) {
  if (order.status === "FAILED") {
    return { title: "Order not completed", detail: order.failureReason ? FAILURE[order.failureReason] : "Your tickets were released." };
  }
  if (order.status === "PENDING") {
    return {
      title: "Waiting for payment",
      detail: `Your tickets are held until ${formatDateTime(order.expiresAt)}. This page updates by itself.`,
    };
  }
  return ready
    ? { title: "You’re going", detail: "Show a QR code at the door. Each one admits one person." }
    : { title: "Payment confirmed", detail: "Your tickets are being issued. This page updates by itself." };
}

function Ticket({ ticket, tenantId }: { ticket: Order["tickets"][number]; tenantId: string }) {
  const valid = ticket.ticketStatus === "VALID";
  return (
    <li className="flex flex-col rounded-xl border border-line bg-panel sm:flex-row">
      <div className="flex flex-1 flex-col justify-between gap-6 p-6">
        <div>
          <h3 className="text-2xl font-bold break-words">{ticket.eventTitle}</h3>
          <p className="mt-1 text-muted">{formatDateTime(ticket.startsAt)}</p>
        </div>
        <p className="font-semibold">
          {ticket.ticketTypeName}
          <span className="block font-normal text-muted">
            {ticket.seat ?? `Ticket ${ticket.unitIndex} of ${ticket.quantity}`}
          </span>
          {valid && ticket.checkedInAt && (
            <span className="mt-3 block text-wait">Used on {formatDateTime(ticket.checkedInAt)}</span>
          )}
        </p>
      </div>
      <div className="flex items-center justify-center border-t-2 border-dashed border-line p-6 sm:tear sm:border-t-0">
        {valid ? (
          // Always dark on white: many scanners cannot read inverted codes.
          <QRCodeSVG
            value={signTicket(tenantId, ticket.ticketId)}
            size={200}
            level="M"
            marginSize={4}
            title={`QR code for ${ticket.seat ?? `ticket ${ticket.unitIndex}`}`}
            className="rounded-lg"
          />
        ) : (
          <p className="flex size-50 items-center justify-center text-center font-semibold text-bad">No longer valid</p>
        )}
      </div>
    </li>
  );
}
