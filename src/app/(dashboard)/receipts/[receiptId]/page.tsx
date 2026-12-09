import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, MessageCircle } from "lucide-react";
import { whatsappShareUrl } from "@/lib/whatsapp";
import { receiptMessage } from "@/features/notifications/templates";
import { appUrl } from "@/features/notifications/service";
import { requirePageOrgContext } from "@/server/auth/session";
import { db } from "@/server/db";
import { getReceipt } from "@/features/payments/service";
import { ReceiptCard } from "@/features/payments/receipt-card";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState } from "@/components/feedback/states";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { uuidParam } from "@/lib/validation";

export const metadata: Metadata = { title: "Receipt" };

export default function ReceiptPage({ params, searchParams }: PageProps<"/receipts/[receiptId]">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <ReceiptView params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ReceiptView({ params, searchParams }: Pick<PageProps<"/receipts/[receiptId]">, "params" | "searchParams">) {
  const [{ receiptId }, sp] = await Promise.all([params, searchParams]);
  if (!uuidParam.safeParse(receiptId).success) notFound();
  const ctx = await requirePageOrgContext();
  const r = await getReceipt(db, ctx, receiptId).catch(() => null);
  if (!r) notFound();
  const s = r.snapshot;
  const amount = BigInt(s.amountPaise);
  const cancelled = r.status === "cancelled";

  return (
    <div className="grid max-w-2xl grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title={`Receipt ${s.number}`}
        back={{ href: `/payments/${r.paymentId}`, label: "Payment" }}
        actions={
          <>
            <Button asChild>
              <a href={`/api/receipts/${r.id}/pdf`} download={`${s.number.replaceAll("/", "-")}.pdf`}>
                <Download aria-hidden /> Download PDF
              </a>
            </Button>
            {!cancelled && (
              <Button asChild variant="outline">
                <a
                  href={whatsappShareUrl(
                    receiptMessage(
                      {
                        organizationName: s.organizationName,
                        renterName: s.renterName.split(" ")[0]!,
                        amountPaise: amount,
                        receiptNumber: s.number,
                        paidOn: s.paidOn,
                        unitLabel: `${s.propertyName} · ${s.unitName}`,
                      },
                      appUrl(`/portal/receipts/${r.id}`),
                    ).text,
                    s.renterPhone,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle aria-hidden /> Share on WhatsApp
                </a>
              </Button>
            )}
          </>
        }
      />
      {sp.recorded === "1" && (
        <Alert variant="success" role="status">
          Payment recorded. Download the receipt to share it with the renter.
        </Alert>
      )}
      <ReceiptCard snapshot={s} cancelled={cancelled} />
      <p className="text-sm">
        <Link href={`/payments/${r.paymentId}`} className="text-primary hover:underline">
          View payment
        </Link>
      </p>
    </div>
  );
}
