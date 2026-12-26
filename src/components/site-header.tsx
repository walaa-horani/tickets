import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { getTenantName } from "@/server/tenant";

/** The organizer's name, linking to the section's home, with an optional action on the right. */
export function SiteHeader({ href, tenant, children }: { href: "/" | "/dashboard"; tenant: () => Promise<string>; children?: ReactNode }) {
  return (
    <header className="border-b border-line bg-panel">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
        <Link href={href} className="truncate text-lg font-bold">
          <Suspense fallback={<Skeleton className="h-5 w-40" />}>
            <TenantName tenant={tenant} />
          </Suspense>
        </Link>
        {children}
      </div>
    </header>
  );
}

async function TenantName({ tenant }: { tenant: () => Promise<string> }) {
  return getTenantName(await tenant());
}

export function Skeleton({ className }: { className: string }) {
  return <span aria-hidden className={`block animate-pulse rounded-lg bg-line ${className}`} />;
}
