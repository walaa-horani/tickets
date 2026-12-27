import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LogoutButton } from "@/components/logout-button";
import { SiteHeader, Skeleton } from "@/components/site-header";
import { StatusBadge } from "@/components/status-badge";
import { formatDateTime, formatMoney } from "@/lib/format";
import { getPurchases } from "@/server/marketplace";
import { getSession } from "@/server/session";

export const metadata: Metadata = { title: "My tickets" };

export default function MyTicketsPage() {
  return (
    <>
      <SiteHeader href="/">
        <LogoutButton />
      </SiteHeader>
      <main className="mx-auto max-w-3xl px-5 py-10 sm:py-14">
        <h1 className="mb-6 text-4xl font-bold sm:text-5xl">My tickets</h1>
        <Suspense fallback={<Skeleton className="h-64" />}>
          <Purchases />
        </Suspense>
      </main>
    </>
  );
}

async function Purchases() {
  const session = await getSession();
  if (!session) redirect("/login");
  const purchases = await getPurchases(session);
  if (purchases.length === 0) {
    return (
      <div className="rounded-xl border border-line bg-panel p-8">
        <p className="mb-5 text-muted">Nothing here yet, {session.name}. Tickets you buy while logged in appear on this page.</p>
        <Link href="/" className="button">
          Find an event
        </Link>
      </div>
    );
  }
  return (
    <ul className="divide-y divide-line rounded-xl border border-line bg-panel">
      {purchases.map((order) => (
        <li key={order.id} className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="min-w-0">
            <h2 className="text-xl font-bold break-words">{order.eventTitle}</h2>
            <p className="mt-1 font-semibold break-words">By {order.organizer}</p>
            <p className="mt-1 mb-3 text-muted">
              {formatDateTime(order.startsAt)}. {order.quantity} {order.quantity === 1 ? "ticket" : "tickets"},{" "}
              {formatMoney(order.totalMinor, order.currency)}
            </p>
            <StatusBadge status={order.status} />
          </div>
          <Link href={`/orders/${order.id}`} aria-label={`Open order: ${order.eventTitle}`} className="button-quiet">
            {order.status === "CONFIRMED" ? "Show QR codes" : "See order"}
          </Link>
        </li>
      ))}
    </ul>
  );
}
