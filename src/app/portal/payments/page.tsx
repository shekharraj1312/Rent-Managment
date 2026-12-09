import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { IndianRupee } from "lucide-react";
import { requirePageRenterContext } from "@/server/auth/session";
import { db } from "@/server/db";
import { listMyPayments } from "@/features/portal/service";
import { PAYMENT_METHOD_LABELS } from "@/features/invoices/status";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, LoadingState } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { formatInr } from "@/lib/money";
import { formatBusinessDate } from "@/lib/business-dates";

export const metadata: Metadata = { title: "My payments" };

export default function PortalPaymentsPage() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)]">
      <PageHeader title="Payments" description="Payments your landlord has recorded, with receipts." />
      <Suspense fallback={<LoadingState />}>
        <Payments />
      </Suspense>
    </div>
  );
}

async function Payments() {
  const ctx = await requirePageRenterContext();
  const rows = await listMyPayments(db, ctx);
  if (rows.length === 0) return <EmptyState title="No payments recorded yet" description="When your landlord records a payment, its receipt appears here." />;
  return (
    <ul className="bg-card divide-y rounded-xl border">
      {rows.map((p) => {
        const inner = (
          <>
            <IndianRupee className="text-primary size-5 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{p.receiptNumber ? `Receipt ${p.receiptNumber}` : "Payment"}</span>
              <span className="text-muted-foreground block truncate text-sm">
                {formatBusinessDate(p.paidOn)} · {PAYMENT_METHOD_LABELS[p.method]} · {p.propertyName} · {p.unitName}
              </span>
            </span>
            <span className={p.status === "reversed" ? "text-muted-foreground font-medium tabular-nums line-through" : "font-medium tabular-nums"}>{formatInr(p.amountPaise)}</span>
            {p.status === "reversed" && <Badge variant="destructive">Reversed</Badge>}
          </>
        );
        return (
          <li key={p.id}>
            {p.receiptId ? (
              <Link href={`/portal/receipts/${p.receiptId}`} className="hover:bg-accent flex items-center gap-3 px-4 py-3">
                {inner}
              </Link>
            ) : (
              <div className="flex items-center gap-3 px-4 py-3">{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
