import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { requirePageRenterContext } from "@/server/auth/session";
import { db } from "@/server/db";
import { getMyReceipt } from "@/features/portal/service";
import { ReceiptCard } from "@/features/payments/receipt-card";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { uuidParam } from "@/lib/validation";

export const metadata: Metadata = { title: "Receipt" };

export default function PortalReceiptPage({ params }: PageProps<"/portal/receipts/[receiptId]">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <ReceiptView params={params} />
    </Suspense>
  );
}

async function ReceiptView({ params }: Pick<PageProps<"/portal/receipts/[receiptId]">, "params">) {
  const { receiptId } = await params;
  if (!uuidParam.safeParse(receiptId).success) notFound();
  const ctx = await requirePageRenterContext();
  const r = await getMyReceipt(db, ctx, receiptId).catch(() => null);
  if (!r) notFound();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title={`Receipt ${r.number}`}
        back={{ href: "/portal/payments", label: "Payments" }}
        actions={
          <Button asChild>
            <a href={`/api/portal/receipts/${r.id}/pdf`} download={`${r.number.replaceAll("/", "-")}.pdf`}>
              <Download aria-hidden /> Download PDF
            </a>
          </Button>
        }
      />
      <ReceiptCard snapshot={r.snapshot} cancelled={r.status === "cancelled"} />
    </div>
  );
}
