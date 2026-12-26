import Link from "next/link";
import { Suspense } from "react";
import { AutoRefresh } from "@/components/auto-refresh";
import { CorrelationBadge } from "@/components/correlation-badge";
import { Skeleton } from "@/components/site-header";
import { StatusBadge } from "@/components/status-badge";
import { TicketTypeList } from "@/components/ticket-type-list";
import { formatDateTime, formatMoney } from "@/lib/format";
import { listEvents, listOrders, ORDER_LIMIT } from "@/server/organizer";
import { requireOrganizer } from "@/server/tenant";

export default function DashboardPage() {
  return (
    <div className="space-y-14">
      <section>
        <div className="mb-5 flex items-center justify-between gap-4">
          <h1 className="text-3xl font-bold">Events</h1>
          <Link href="/dashboard/events/new" className="button">
            New event
          </Link>
        </div>
        <Suspense fallback={<Skeleton className="h-64" />}>
          <Events />
        </Suspense>
      </section>
      <section>
        <div className="mb-5 flex items-baseline justify-between gap-4">
          <h2 className="text-3xl font-bold">Orders</h2>
          <p className="text-sm text-muted">Newest {ORDER_LIMIT}, updates every 3 seconds</p>
        </div>
        <Suspense fallback={<Skeleton className="h-64" />}>
          <Orders />
        </Suspense>
      </section>
    </div>
  );
}

async function Events() {
  const events = await listEvents(await requireOrganizer());
  if (events.length === 0) {
    return <Empty>No events yet. Create one to start selling.</Empty>;
  }
  return (
    <ul className="divide-y divide-line rounded-xl border border-line bg-panel">
      {events.map((event) => (
        <li key={event.id} className="grid gap-4 p-5 lg:grid-cols-[1fr_1.4fr] lg:gap-10">
          <div className="min-w-0">
            <h3 className="text-lg font-bold break-words">
              <Link href={`/dashboard/events/${event.id}`} className="underline-offset-4 hover:underline">
                {event.title}
              </Link>
            </h3>
            <p className="mt-1 mb-3 text-muted">{formatDateTime(event.startsAt)}</p>
            <div className="flex items-center gap-4">
              <StatusBadge status={event.status} />
              <Link
                href={`/dashboard/events/${event.id}`}
                aria-label={`Edit ${event.title}`}
                className="font-semibold underline underline-offset-4"
              >
                Edit
              </Link>
            </div>
          </div>
          <TicketTypeList event={event} />
        </li>
      ))}
    </ul>
  );
}

async function Orders() {
  const orders = await listOrders(await requireOrganizer());
  return (
    <>
      <AutoRefresh seconds={3} />
      {orders.length === 0 ? (
        <Empty>No orders yet. They appear here as buyers check out.</Empty>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-panel">
          <table className="w-full min-w-3xl text-left">
            <thead className="border-b border-line text-sm text-muted">
              <tr>
                {["Status", "Buyer", "Event"].map((heading) => (
                  <th key={heading} scope="col" className="px-5 py-3 font-semibold">
                    {heading}
                  </th>
                ))}
                <th scope="col" className="px-5 py-3 text-right font-semibold">Total</th>
                <th scope="col" className="px-5 py-3 font-semibold">Placed</th>
                <th scope="col" className="px-5 py-3 font-semibold">Trace</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {orders.map((order) => (
                <tr key={order.id}>
                  <td className="px-5 py-3">
                    <StatusBadge status={order.status} />
                  </td>
                  <td className="max-w-56 truncate px-5 py-3" title={order.buyerEmail}>
                    {order.buyerEmail}
                  </td>
                  <td className="px-5 py-3">
                    {order.quantity} × {order.eventTitle}
                  </td>
                  <td className="px-5 py-3 text-right font-semibold tabular-nums">
                    {formatMoney(order.totalMinor, order.currency)}
                  </td>
                  <td className="px-5 py-3 whitespace-nowrap text-muted tabular-nums">{formatDateTime(order.createdAt)}</td>
                  <td className="px-5 py-3">
                    <CorrelationBadge id={order.correlationId} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Empty({ children }: { children: string }) {
  return <p className="rounded-xl border border-line bg-panel p-8 text-muted">{children}</p>;
}
