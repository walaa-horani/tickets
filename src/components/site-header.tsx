import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { getTenantName } from "@/server/tenant";

interface Props {
  href: "/" | "/dashboard" | "/scan";
  /** Whose pages these are. Leave it out on pages shared by all companies. */
  tenant?: () => Promise<string>;
  children?: ReactNode;
}

/** The organizer's or the platform's name, linking to the section's home, with an optional action on the right. */
export function SiteHeader({ href, tenant, children }: Props) {
  return (
    <header className="border-b border-line bg-panel">
      <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center justify-between gap-x-4 px-5 py-2">
        <Link href={href} className="truncate text-lg font-bold">
          {tenant ? (
            <Suspense fallback={<Skeleton className="h-5 w-40" />}>
              <TenantName tenant={tenant} />
            </Suspense>
          ) : (
            "Tickets"
          )}
        </Link>
        {children}
      </div>
    </header>
  );
}

async function TenantName({ tenant }: { tenant: () => Promise<string> }) {
  return getTenantName(await tenant());
}

/** Streams in on its own, so the rest of the page does not wait for it. */
export function Organizer({ tenantId }: { tenantId: string }) {
  return (
    <p className="mb-2 min-h-6 text-muted">
      <Suspense>
        By <TenantName tenant={async () => tenantId} />
      </Suspense>
    </p>
  );
}

export function Skeleton({ className }: { className: string }) {
  return <span aria-hidden className={`block animate-pulse rounded-lg bg-line ${className}`} />;
}
