import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { IndianRupee, MessageCircle } from "lucide-react";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { getInvoiceDetail } from "@/features/invoices/service";
import { InvoiceStatusBadge } from "@/features/invoices/invoice-status-badge";
import { InvoiceActions } from "@/features/invoices/invoice-actions";
import { PAYMENT_METHOD_LABELS } from "@/features/invoices/status";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatInr } from "@/lib/money";
import { formatBusinessDate, todayIST } from "@/lib/business-dates";
import { formatIndianMobile } from "@/lib/phone";
import { uuidParam } from "@/lib/validation";
import { whatsappShareUrl } from "@/lib/whatsapp";
import { reminderMessage } from "@/features/notifications/templates";
import { appUrl } from "@/features/notifications/service";
import { SendReminderButton } from "@/features/notifications/inbox-buttons";

export const metadata: Metadata = { title: "Invoice" };

export default function InvoicePage({ params }: PageProps<"/invoices/[invoiceId]">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <InvoiceDetail params={params} />
    </Suspense>
  );
}

async function InvoiceDetail({ params }: Pick<PageProps<"/invoices/[invoiceId]">, "params">) {
  const { invoiceId } = await params;
  if (!uuidParam.safeParse(invoiceId).success) notFound();
  const ctx = await requirePageOrgContext();
  const d = await getInvoiceDetail(db, ctx, invoiceId).catch(() => null);
  if (!d) notFound();
  const { invoice: inv, place, renter, lines, allocations } = d;
  const today = todayIST();
  const balance = inv.totalPaise - inv.amountPaidPaise;
  const live = inv.status !== "void";
  const canPay = live && balance > 0n && can(ctx, "payment:record");

  return (
    <div className="grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title={`Invoice ${inv.number}`}
        back={{ href: "/invoices", label: "Invoices" }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <InvoiceStatusBadge invoice={inv} today={today} />
            <Link href={`/tenancies/${inv.tenancyId}`} className="hover:underline">
              {renter?.fullName ?? "Tenancy"} · {place.propertyName} · {place.unitName}
            </Link>
          </span>
        }
        actions={
          canPay && (
            <Button asChild>
              <Link href={`/payments/new?tenancyId=${inv.tenancyId}&invoiceId=${inv.id}`}>
                <IndianRupee aria-hidden /> Record payment
              </Link>
            </Button>
          )
        }
      />
      <Card>
        <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-4 pt-6">
          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-muted-foreground">Period</dt>
              <dd>{inv.periodStart && inv.periodEnd ? `${formatBusinessDate(inv.periodStart)} – ${formatBusinessDate(inv.periodEnd)}` : "One-off charge"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Issued</dt>
              <dd>{formatBusinessDate(inv.issueDate)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Due</dt>
              <dd>
                {formatBusinessDate(inv.dueDate)}
                {inv.graceDays > 0 && <span className="text-muted-foreground"> (+{inv.graceDays} days grace)</span>}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Renter</dt>
              <dd>{renter ? `${renter.fullName}, ${formatIndianMobile(renter.phoneNumber)}` : "—"}</dd>
            </div>
          </dl>
          <table className="w-full text-sm">
            <caption className="sr-only">Invoice lines</caption>
            <tbody className="divide-y">
              {lines.map((l) => (
                <tr key={l.id}>
                  <td className="py-2 pr-3">
                    {l.description}
                    {l.calculation && <span className="text-muted-foreground block text-xs">{l.calculation}</span>}
                  </td>
                  <td className="py-2 text-right tabular-nums">{formatInr(l.amountPaise)}</td>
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
              {live && (
                <tr>
                  <th scope="row" className="py-1 text-left">
                    Balance
                  </th>
                  <td className="py-1 text-right font-semibold tabular-nums">{formatInr(balance)}</td>
                </tr>
              )}
            </tfoot>
          </table>
          {inv.status === "void" && (
            <p className="text-sm">
              Void{inv.voidReason ? `: ${inv.voidReason}` : ""}. Kept for the record; it no longer counts as owed.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle as="h2">Payments applied</CardTitle>
        </CardHeader>
        <CardContent>
          {allocations.length === 0 ? (
            <p className="text-muted-foreground text-sm">Nothing paid yet.</p>
          ) : (
            <ul className="divide-y text-sm">
              {allocations.map((a) => (
                <li key={a.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
                  <span className="w-28 shrink-0">{a.paidOn ? formatBusinessDate(a.paidOn) : formatBusinessDate(a.createdAt.toISOString().slice(0, 10))}</span>
                  <span className={a.amountPaise < 0n ? "text-destructive" : "font-medium"}>{formatInr(a.amountPaise)}</span>
                  <span className="text-muted-foreground">
                    {a.fromCredit ? "From advance" : a.method ? PAYMENT_METHOD_LABELS[a.method] : ""}
                    {a.amountPaise < 0n && " · reversed"}
                  </span>
                  {a.paymentId && (
                    <Link href={`/payments/${a.paymentId}`} className="text-primary ml-auto hover:underline">
                      {a.receiptNumber ?? "Payment"}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {live && balance > 0n && can(ctx, "notification:send") && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Remind the renter</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <p className="text-muted-foreground text-sm">
              Automatic reminders go out before and after the due date. Send one now in the portal and by email, or share the message on WhatsApp.
            </p>
            <div className="flex flex-wrap items-start gap-2">
              <SendReminderButton invoiceId={inv.id} />
              {renter && (
                <Button asChild variant="outline">
                  <a
                    href={whatsappShareUrl(
                      reminderMessage(
                        "manual_reminder",
                        {
                          organizationName: ctx.organizationName,
                          renterName: renter.fullName.split(" ")[0]!,
                          invoiceNumber: inv.number,
                          period: inv.periodStart && inv.periodEnd ? `${formatBusinessDate(inv.periodStart)} – ${formatBusinessDate(inv.periodEnd)}` : null,
                          balancePaise: balance,
                          dueDate: inv.dueDate,
                          unitLabel: `${place.propertyName} · ${place.unitName}`,
                        },
                        appUrl("/portal"),
                      ).text,
                      renter.phoneNumber,
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MessageCircle aria-hidden /> Share on WhatsApp
                  </a>
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {live && (can(ctx, "invoice:create") || can(ctx, "invoice:void")) && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Corrections</CardTitle>
          </CardHeader>
          <CardContent>
            <InvoiceActions invoiceId={inv.id} canAdjust={can(ctx, "invoice:create")} canVoid={can(ctx, "invoice:void")} hasPayments={inv.amountPaidPaise > 0n} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
