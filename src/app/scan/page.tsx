import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LogoutButton } from "@/components/logout-button";
import { SiteHeader, Skeleton } from "@/components/site-header";
import { TicketScanner } from "@/components/ticket-scanner";
import { isOrganizer, requireDoorStaff } from "@/server/tenant";

export const metadata: Metadata = { title: "Scan tickets" };

export default function ScanPage() {
  return (
    <>
      <SiteHeader href="/scan" tenant={async () => (await requireDoorStaff()).tenantId}>
        <div className="flex shrink-0 items-center gap-5">
          <Suspense>
            <DashboardLink />
          </Suspense>
          <LogoutButton />
        </div>
      </SiteHeader>
      <main className="mx-auto max-w-xl px-5 py-10">
        <h1 className="mb-6 text-4xl font-bold">Scan tickets</h1>
        <Suspense fallback={<Skeleton className="h-64" />}>
          <ScannerForStaff />
        </Suspense>
      </main>
    </>
  );
}

async function ScannerForStaff() {
  await requireDoorStaff();
  return <TicketScanner />;
}

/** Scanners have no dashboard. */
async function DashboardLink() {
  const { role } = await requireDoorStaff();
  if (!isOrganizer(role)) return null;
  return (
    <Link href="/dashboard" className="font-semibold underline underline-offset-4">
      Dashboard
    </Link>
  );
}
