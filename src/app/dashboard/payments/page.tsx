import { connection } from "next/server";
import { Suspense } from "react";
import { PaymentsForm } from "@/components/payments-form";
import { Skeleton } from "@/components/site-header";
import { getPaymentsStatus, type PaymentsStatus } from "@/server/connect";
import { getPaymentsManager } from "@/server/tenant";

export default function PaymentsPage() {
  return (
    <div className="max-w-2xl">
      <h1 className="mb-6 text-3xl font-bold">Payments</h1>
      <Suspense fallback={<Skeleton className="h-48" />}>
        <Status />
      </Suspense>
    </div>
  );
}

const TEXT: Record<PaymentsStatus, { title: string; detail: string }> = {
  "not linked": {
    title: "You cannot sell yet",
    detail: "Set up a Stripe account. Buyers then pay you directly, and our fee is taken from each order.",
  },
  incomplete: {
    title: "Stripe is not ready yet",
    detail: "Stripe needs more details from you, or is still checking them. Buyers cannot pay until this is done.",
  },
  active: { title: "You can take payments", detail: "Buyers pay straight into your Stripe account." },
};

async function Status() {
  await connection();
  const manager = await getPaymentsManager();
  if (!manager) return <Panel title="Ask an owner or admin" detail="Only they can see and set up payments." />;
  const status = await getPaymentsStatus(manager.tenantId);
  return (
    <Panel {...TEXT[status]}>{status !== "active" && <PaymentsForm linked={status === "incomplete"} />}</Panel>
  );
}

function Panel({ title, detail, children }: { title: string; detail: string; children?: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-panel p-6">
      <h2 className="text-xl font-bold">{title}</h2>
      <p className="mt-2 mb-5 text-muted">{detail}</p>
      {children}
    </section>
  );
}
