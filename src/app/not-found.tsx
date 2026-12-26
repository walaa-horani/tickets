import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-lg px-5 py-24">
      <h1 className="text-3xl font-bold">Nothing here</h1>
      <p className="mt-3 text-muted">The link may be incomplete, or the page was removed.</p>
      <Link href="/" className="button mt-6">
        See all events
      </Link>
    </main>
  );
}
