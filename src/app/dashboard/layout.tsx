import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { SiteHeader } from "@/components/site-header";
import { requireOrganizer } from "@/server/tenant";

export const metadata: Metadata = { title: "Dashboard" };

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SiteHeader href="/dashboard" tenant={requireOrganizer}>
        <Link href="/" className="shrink-0 font-semibold underline underline-offset-4">
          Booking page
        </Link>
      </SiteHeader>
      <main className="mx-auto max-w-6xl px-5 py-10">{children}</main>
    </>
  );
}
