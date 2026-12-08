import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText } from "lucide-react";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { getPaymentDetail } from "@/features/payments/service";
import { PAYMENT_METHOD_LABELS } from "@/features/invoices/status";
import { ReversePayment } from "@/features/payments/reverse-payment";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatInr } from "@/lib/money";
import { formatBusinessDate } from "@/lib/business-dates";
import { formatDateTimeIN } from "@/lib/dates";
import { uuidParam } from "@/lib/validation";

export const metadata: Metadata = { title: "Payment" };

export default function PaymentPage({ params }: PageProps<"/payments/[paymentId]">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <PaymentDetail params={params} />
    </Suspense>
  );
}

async function PaymentDetail({ params }: Pick<PageProps<"/payments/[paymentId]">, "params">) {
  const { paymentId } = await params;
  if (!uuidParam.safeParse(paymentId).success) notFound();
  const ctx = await requirePageOrgContext();
  const d = await getPaymentDetail(db, ctx, paymentId).catch(() => null);
  if (!d) notFound();
  const p = d.payment;
  const reversed = p.status === "reversed";

  return (
    <div className="grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title={`Payment ${formatInr(p.amountPaise)}`}
        back={{ href: "/payments", label: "Payments" }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {reversed ? <Badge variant="destructive">Reversed</Badge> : <Badge variant="success">Recorded</Badge>}
            <Link href={`/tenancies/${p.tenancyId}`} className="hover:underline">
              {d.payerName ?? "Tenancy"} · {d.propertyName} · {d.unitName}
            </Link>
          </span>
        }
        actions={
          d.receiptId && (
            <Button asChild variant="secondary">
              <Link href={`/receipts/${d.receiptId}`}>
                <FileText aria-hidden /> Receipt {d.receiptNumber}
              </Link>
            </Button>
          )
        }
      />
      <Card>
        <CardContent className="pt-6">
          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">Paid on</dt>
              <dd>{formatBusinessDate(p.paidOn)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Method</dt>
              <dd>{PAYMENT_METHOD_LABELS[p.method]}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Reference</dt>
              <dd>{p.reference ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Recorded by</dt>
              <dd>
                {d.recorderName ?? "—"}, {formatDateTimeIN(p.createdAt)}
              </dd>
            </div>
            {p.notes && (
              <div className="col-span-2">
                <dt className="text-muted-foreground">Notes</dt>
                <dd className="whitespace-pre-line">{p.notes}</dd>
              </div>
            )}
          </dl>
          {reversed && (
            <p className="mt-4 text-sm">
              Reversed{d.reversedBy ? ` by ${d.reversedBy}` : ""}
              {d.reversalReason ? `: ${d.reversalReason}` : ""}. The invoices it paid are owed again and its receipt is cancelled.
            </p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle as="h2">Applied to</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="divide-y text-sm">
            {d.allocations.map((a) => (
              <li key={a.id} className="flex items-baseline gap-3 py-2">
                <Link href={`/invoices/${a.invoiceId}`} className="text-primary hover:underline">
                  {a.number}
                </Link>
                <span className="text-muted-foreground">
                  {a.periodStart && a.periodEnd ? `${formatBusinessDate(a.periodStart)} – ${formatBusinessDate(a.periodEnd)}` : "Charge"}
                </span>
                <span className={a.amountPaise < 0n ? "text-destructive ml-auto tabular-nums" : "ml-auto tabular-nums"}>{formatInr(a.amountPaise)}</span>
              </li>
            ))}
            {d.creditPaise > 0n && (
              <li className="flex items-baseline gap-3 py-2">
                <span>Kept as advance</span>
                <span className="ml-auto tabular-nums">{formatInr(d.creditPaise)}</span>
              </li>
            )}
            {d.allocations.length === 0 && d.creditPaise === 0n && <li className="text-muted-foreground py-2">Nothing applied.</li>}
          </ul>
        </CardContent>
      </Card>
      {!reversed && p.method !== "deposit" && can(ctx, "payment:reverse") && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Reverse payment</CardTitle>
          </CardHeader>
          <CardContent>
            <ReversePayment paymentId={p.id} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
