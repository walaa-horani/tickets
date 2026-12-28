import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LoginForm } from "@/components/login-form";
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
  if (session) redirect(homeOf(session.role));
  return <LoginForm />;
}
