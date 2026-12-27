import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SignUpForm } from "@/components/sign-up-form";
import { SiteHeader, Skeleton } from "@/components/site-header";
import { getSession } from "@/server/session";
import { homeOf } from "@/server/tenant";

export const metadata: Metadata = { title: "Sign up" };

export default function SignUpPage() {
  return (
    <>
      <SiteHeader href="/" />
      <main className="mx-auto max-w-lg px-5 py-10 sm:py-14">
        <h1 className="mb-6 text-4xl font-bold">Create your account</h1>
        <div className="rounded-xl border border-line bg-panel p-6">
          <Suspense fallback={<Skeleton className="h-96" />}>
            <SignUpPanel />
          </Suspense>
        </div>
        <p className="mt-6 text-muted">
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-ink underline underline-offset-4">
            Log in
          </Link>
        </p>
      </main>
    </>
  );
}

async function SignUpPanel() {
  const session = await getSession();
  if (session) redirect(homeOf(session.role));
  return <SignUpForm />;
}
