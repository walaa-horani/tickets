"use client";

export default function ErrorPage() {
  return (
    <main className="mx-auto max-w-lg px-5 py-24">
      <h1 className="text-3xl font-bold">This page could not load</h1>
      <p className="mt-3 text-muted">The problem is on our side. Reload to try again.</p>
      <button type="button" className="button mt-6" onClick={() => window.location.reload()}>
        Reload
      </button>
    </main>
  );
}
