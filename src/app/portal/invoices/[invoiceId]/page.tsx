import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageRenterContext } from "@/server/auth/session";
import { db } from "@/server/db";
import { getMyInvoice } from "@/features/portal/service";
import { InvoiceStatusBadge } from "@/features/invoices/invoice-status-badge";
import { PAYMENT_METHOD_LABELS } from "@/features/invoices/status";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState } from "@/components/feedback/states";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatInr } from "@/lib/money";
import { formatBusinessDate, todayIST } from "@/lib/business-dates";
import { uuidParam } from "@/lib/validation";

export const metadata: Metadata = { title: "Invoice" };

export default function PortalInvoicePage({ params }: PageProps<"/portal/invoices/[invoiceId]">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <InvoiceView params={params} />
    </Suspense>
  );
}

async function InvoiceView({ params }: Pick<PageProps<"/portal/invoices/[invoiceId]">, "params">) {
  const { invoiceId } = await params;
  if (!uuidParam.safeParse(invoiceId).success) notFound();
  const ctx = await requirePageRenterContext();
  const d = await getMyInvoice(db, ctx, invoiceId).catch(() => null);
  if (!d) notFound();
  const inv = d.invoice;
  const balance = inv.totalPaise - inv.amountPaidPaise;
  const today = todayIST();

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title={inv.periodStart && inv.periodEnd ? `Rent ${formatBusinessDate(inv.periodStart)} – ${formatBusinessDate(inv.periodEnd)}` : `Invoice ${inv.number}`}
        back={{ href: "/portal", label: "My rentals" }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <InvoiceStatusBadge invoice={inv} today={today} />
            <span>
              {d.organizationName} · {d.propertyName} · {d.unitName}
            </span>
          </span>
        }
      />
      <Card>
        <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-4 pt-6">
          <dl className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-muted-foreground">Invoice</dt>
              <dd>{inv.number}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Due</dt>
              <dd>
                {formatBusinessDate(inv.dueDate)}
                {inv.graceDays > 0 && <span className="text-muted-foreground"> (+{inv.graceDays} days grace)</span>}
              </dd>
            </div>
          </dl>
          <table className="w-full text-sm">
            <caption className="sr-only">Invoice lines</caption>
            <tbody className="divide-y">
              {d.lines.map((l) => (
                <tr key={l.id}>
                  <td className="py-2 pr-3 break-words">
                    {l.description}
                    {l.calculation && <span className="text-muted-foreground block text-xs">{l.calculation}</span>}
                  </td>
                  <td className="py-2 text-right whitespace-nowrap tabular-nums">{formatInr(l.amountPaise)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2">
              <tr>
                <th scope="row" className="py-2 text-left">
                  Total
                </th>
                <td className="py-2 text-right font-semibold tabular-nums">{formatInr(inv.totalPaise)}</td>
              </tr>
              <tr>
                <th scope="row" className="text-muted-foreground py-1 text-left font-normal">
                  Paid
                </th>
                <td className="py-1 text-right tabular-nums">{formatInr(inv.amountPaidPaise)}</td>
              </tr>
              {inv.status !== "void" && (
                <tr>
                  <th scope="row" className="py-1 text-left">
                    To pay
                  </th>
                  <td className="py-1 text-right font-semibold tabular-nums" data-testid="portal-invoice-balance">
                    {formatInr(balance)}
                  </td>
                </tr>
              )}
            </tfoot>
          </table>
          {inv.status === "void" && <p className="text-sm">This invoice was cancelled by your landlord. You don&apos;t need to pay it.</p>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle as="h2">Payments</CardTitle>
        </CardHeader>
        <CardContent>
          {d.allocations.length === 0 ? (
            <p className="text-muted-foreground text-sm">No payment recorded yet.</p>
          ) : (
            <ul className="divide-y text-sm">
              {d.allocations.map((a) => (
                <li key={a.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
                  <span className="w-28 shrink-0">{formatBusinessDate(a.paidOn ?? a.createdAt.toISOString().slice(0, 10))}</span>
                  <span className={a.amountPaise < 0n ? "text-destructive" : "font-medium"}>{formatInr(a.amountPaise)}</span>
                  <span className="text-muted-foreground">
                    {a.fromCredit ? "From advance" : a.method ? PAYMENT_METHOD_LABELS[a.method] : ""}
                    {a.amountPaise < 0n && " · reversed"}
                  </span>
                  {a.receiptId && a.amountPaise > 0n && (
                    <Link href={`/portal/receipts/${a.receiptId}`} className="text-primary ml-auto hover:underline">
                      Receipt {a.receiptNumber}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
