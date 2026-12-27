import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LoginForm } from "@/components/login-form";
import { LogoutButton } from "@/components/logout-button";
import { SiteHeader, Skeleton } from "@/components/site-header";
import { getSession } from "@/server/session";
import { homeOf } from "@/server/tenant";

export const metadata: Metadata = { title: "Log in" };

export default function LoginPage() {
  return (
    <>
      <SiteHeader href="/" />
      <main className="mx-auto max-w-md px-5 py-10 sm:py-14">
        <h1 className="mb-6 text-4xl font-bold">Log in</h1>
        <div className="rounded-xl border border-line bg-panel p-6">
          <Suspense fallback={<Skeleton className="h-64" />}>
            <LoginPanel />
          </Suspense>
        </div>
        <p className="mt-6 text-muted">
          New here?{" "}
          <Link href="/signup" className="font-semibold text-ink underline underline-offset-4">
            Create an account
          </Link>
        </p>
      </main>
    </>
  );
}

async function LoginPanel() {
  const session = await getSession();
  if (!session) return <LoginForm />;
  const home = homeOf(session.role);
  if (home !== "/login") redirect(home);
  return (
    <div className="space-y-6">
      <p>
        You are logged in as <strong>{session.name}</strong>. This account cannot open the dashboard: it is for owners,
        admins and staff.
      </p>
      <LogoutButton />
    </div>
  );
}
