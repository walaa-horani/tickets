import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { LogoutButton } from "@/components/logout-button";
import { SiteHeader } from "@/components/site-header";
import { requireOrganizer } from "@/server/tenant";

export const metadata: Metadata = { title: "Dashboard" };

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SiteHeader href="/dashboard" tenant={requireOrganizer}>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <Link href="/scan" className="font-semibold underline underline-offset-4">
            Scan tickets
          </Link>
          <Link href="/dashboard/payments" className="font-semibold underline underline-offset-4">
            Payments
          </Link>
          <Link href="/" className="font-semibold underline underline-offset-4">
            Booking page
          </Link>
          <LogoutButton />
        </div>
      </SiteHeader>
      <main className="mx-auto max-w-6xl px-5 py-10">{children}</main>
    </>
  );
}
