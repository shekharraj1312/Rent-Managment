import Link from "next/link";
import { DoorOpen, IndianRupee } from "lucide-react";
import type { OrgContext } from "@/server/permissions/context";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { getTenancyAccount, listInvoices } from "@/features/invoices/service";
import { listPayments } from "@/features/payments/service";
import { listDepositTransactions } from "@/features/deposits/service";
import { InvoiceStatusBadge } from "@/features/invoices/invoice-status-badge";
import { TenancyBillingActions } from "@/features/invoices/invoice-actions";
import { PAYMENT_METHOD_LABELS } from "@/features/invoices/status";
import { DepositActions } from "@/features/deposits/deposit-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatInr } from "@/lib/money";
import { formatBusinessDate, type BusinessDate } from "@/lib/business-dates";

const DEPOSIT_LABELS = { received: "Received", deduction: "Deducted", refund: "Refunded", adjustment: "Corrected" } as const;

type T = { id: string; status: string; depositAgreedPaise: bigint | null };

/** Money on the tenancy page: balance, invoices, payments, deposit (manifest §11.3). */
export async function TenancyMoney({ ctx, tenancy: t, today }: { ctx: OrgContext; tenancy: T; today: BusinessDate }) {
  const billed = ["active", "notice_given", "moved_out"].includes(t.status);
  const canInvoices = can(ctx, "invoice:read");
  const canPayments = can(ctx, "payment:read");
  const canDeposit = can(ctx, "deposit:read");
  if (!billed && !canDeposit) return null;

  const [account, invoices, paymentList, deposits] = await Promise.all([
    canInvoices ? getTenancyAccount(db, ctx, t.id, { today }) : null,
    canInvoices && billed ? listInvoices(db, ctx, { view: "all", q: undefined, page: 1 }, { today, tenancyId: t.id }) : null,
    canPayments && billed ? listPayments(db, ctx, { q: undefined, page: 1 }, { tenancyId: t.id }) : null,
    canDeposit ? listDepositTransactions(db, ctx, t.id) : null,
  ]);
  const open = t.status === "active" || t.status === "notice_given";
  const canPay = open && can(ctx, "payment:record");
  const held = account?.depositHeldPaise ?? deposits?.reduce((s, d) => s + d.amountPaise, 0n) ?? 0n;
  const suggested = t.depositAgreedPaise != null && t.depositAgreedPaise > held ? String((t.depositAgreedPaise - held) / 100n) : "";

  return (
    <>
      {billed && account && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle as="h2">Rent account</CardTitle>
            <div className="flex flex-wrap gap-2">
              {canPay && (
                <Button asChild size="sm">
                  <Link href={`/payments/new?tenancyId=${t.id}`}>
                    <IndianRupee aria-hidden /> Record payment
                  </Link>
                </Button>
              )}
              {open && can(ctx, "tenancy:move_out") && (
                <Button asChild size="sm" variant="outline">
                  <Link href={`/tenancies/${t.id}/move-out`}>
                    <DoorOpen aria-hidden /> Move out
                  </Link>
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-4">
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-muted-foreground">Owed now</dt>
                <dd className="text-lg font-semibold tabular-nums">{formatInr(account.duePaise)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Overdue</dt>
                <dd className={account.overduePaise > 0n ? "text-destructive text-lg font-semibold tabular-nums" : "text-lg font-semibold tabular-nums"}>
                  {formatInr(account.overduePaise)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Advance</dt>
                <dd className="text-lg font-semibold tabular-nums">{formatInr(account.creditPaise)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Billed so far</dt>
                <dd className="text-lg font-semibold tabular-nums">{formatInr(account.billedPaise)}</dd>
              </div>
            </dl>
            {invoices && invoices.rows.length > 0 && (
              <div>
                <h3 className="mb-1 text-sm font-medium">Invoices</h3>
                <ul className="divide-y text-sm">
                  {invoices.rows.slice(0, 6).map((i) => (
                    <li key={i.id}>
                      <Link href={`/invoices/${i.id}`} className="hover:bg-accent -mx-2 flex items-center gap-3 rounded px-2 py-2">
                        <span className="min-w-0 flex-1 truncate">
                          {i.number}
                          <span className="text-muted-foreground">
                            {" "}
                            · {i.periodStart && i.periodEnd ? `${formatBusinessDate(i.periodStart)} – ${formatBusinessDate(i.periodEnd)}` : "Charge"}
                          </span>
                        </span>
                        <span className="tabular-nums">{formatInr(i.totalPaise)}</span>
                        <InvoiceStatusBadge invoice={i} today={today} />
                      </Link>
                    </li>
                  ))}
                </ul>
                {invoices.total > 6 && (
                  <Link href={`/invoices?view=all&q=${encodeURIComponent(invoices.rows[0]!.renterName ?? "")}`} className="text-primary text-sm hover:underline">
                    All {invoices.total} invoices
                  </Link>
                )}
              </div>
            )}
            {paymentList && paymentList.rows.length > 0 && (
              <div>
                <h3 className="mb-1 text-sm font-medium">Payments</h3>
                <ul className="divide-y text-sm">
                  {paymentList.rows.slice(0, 6).map((p) => (
                    <li key={p.id}>
                      <Link href={`/payments/${p.id}`} className="hover:bg-accent -mx-2 flex items-center gap-3 rounded px-2 py-2">
                        <span className="min-w-0 flex-1 truncate">
                          {formatBusinessDate(p.paidOn)} <span className="text-muted-foreground">· {PAYMENT_METHOD_LABELS[p.method]}</span>
                        </span>
                        <span className={p.status === "reversed" ? "text-muted-foreground tabular-nums line-through" : "tabular-nums"}>{formatInr(p.amountPaise)}</span>
                        {p.status === "reversed" && <Badge variant="destructive">Reversed</Badge>}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {open && <TenancyBillingActions tenancyId={t.id} today={today} canGenerate={can(ctx, "invoice:create")} />}
          </CardContent>
        </Card>
      )}

      {deposits && (t.depositAgreedPaise != null || deposits.length > 0) && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Security deposit</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-4">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-muted-foreground">Agreed</dt>
                <dd className="text-lg font-semibold tabular-nums">{t.depositAgreedPaise != null ? formatInr(t.depositAgreedPaise) : "—"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Held now</dt>
                <dd className="text-lg font-semibold tabular-nums">{formatInr(held)}</dd>
              </div>
            </dl>
            {deposits.length > 0 && (
              <ul className="divide-y text-sm">
                {deposits.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
                    <span className="w-28 shrink-0">{formatBusinessDate(d.occurredOn)}</span>
                    <span>{DEPOSIT_LABELS[d.kind]}</span>
                    {d.note && <span className="text-muted-foreground">{d.note}</span>}
                    <span className={d.amountPaise < 0n ? "text-muted-foreground ml-auto tabular-nums" : "ml-auto tabular-nums"}>{formatInr(d.amountPaise)}</span>
                  </li>
                ))}
              </ul>
            )}
            {open && can(ctx, "deposit:record") && <DepositActions tenancyId={t.id} today={today} suggested={suggested} />}
          </CardContent>
        </Card>
      )}
    </>
  );
}
