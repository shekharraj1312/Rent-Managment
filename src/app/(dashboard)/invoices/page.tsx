import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Receipt } from "lucide-react";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { listInvoices } from "@/features/invoices/service";
import { INVOICE_VIEWS, listInvoicesQuerySchema } from "@/features/invoices/validation";
import { InvoiceStatusBadge } from "@/features/invoices/invoice-status-badge";
import { listPropertyOptions } from "@/features/properties/service";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { EmptyState, LoadingState, NoAccess } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { formatInr } from "@/lib/money";
import { formatBusinessDate, todayIST } from "@/lib/business-dates";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Invoices" };

const LABELS: Record<(typeof INVOICE_VIEWS)[number], string> = { unpaid: "Unpaid", overdue: "Overdue", paid: "Paid", void: "Void", all: "All" };

export default function InvoicesPage({ searchParams }: PageProps<"/invoices">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <InvoiceList searchParams={searchParams} />
    </Suspense>
  );
}

async function InvoiceList({ searchParams }: Pick<PageProps<"/invoices">, "searchParams">) {
  const ctx = await requirePageOrgContext();
  if (!can(ctx, "invoice:read")) return <NoAccess what="invoices" />;
  const query = listInvoicesQuerySchema.parse(await searchParams);
  const today = todayIST();
  const [result, propertyOptions] = await Promise.all([listInvoices(db, ctx, query, { today }), listPropertyOptions(db, ctx)]);
  const viewHref = (v: string) => (v === "unpaid" ? "/invoices" : `/invoices?view=${v}`);
  const params = { q: query.q, propertyId: query.propertyId, view: query.view === "unpaid" ? undefined : query.view };

  return (
    <div>
      <PageHeader title="Invoices" description="Rent and charges billed to renters. New rent invoices are created automatically every day." />
      <div className="mb-4 flex gap-1 overflow-x-auto border-b" role="tablist" aria-label="Invoice view">
        {INVOICE_VIEWS.map((v) => (
          <Link
            key={v}
            href={viewHref(v)}
            role="tab"
            aria-selected={query.view === v}
            className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap", query.view === v ? "border-primary text-foreground" : "text-muted-foreground border-transparent")}
          >
            {LABELS[v]}
          </Link>
        ))}
      </div>
      <form method="get" className="mb-4 grid gap-2 sm:grid-cols-[1fr_auto_auto]" role="search">
        {query.view !== "unpaid" && <input type="hidden" name="view" value={query.view} />}
        <label className="sr-only" htmlFor="q">
          Search invoices
        </label>
        <Input id="q" name="q" placeholder="Search number, renter, mobile, unit" defaultValue={query.q ?? ""} />
        <label className="sr-only" htmlFor="propertyId">
          Property
        </label>
        <NativeSelect id="propertyId" name="propertyId" defaultValue={query.propertyId ?? ""} className="sm:w-52">
          <option value="">All properties</option>
          {propertyOptions.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </NativeSelect>
        <Button type="submit" variant="secondary">
          Filter
        </Button>
      </form>
      {(query.view === "unpaid" || query.view === "overdue") && result.total > 0 && (
        <p className="mb-3 text-sm">
          {result.total} {result.total === 1 ? "invoice" : "invoices"} · <strong>{formatInr(result.balancePaise)}</strong> to collect
        </p>
      )}
      {result.rows.length === 0 ? (
        <EmptyState
          title={query.q || query.propertyId ? "No invoices match your filters" : query.view === "unpaid" ? "Nothing to collect" : query.view === "overdue" ? "Nothing overdue" : "No invoices"}
          description={query.view === "unpaid" && !query.q ? "Invoices appear here when a tenancy is activated and each month after." : undefined}
        />
      ) : (
        <ul className="bg-card divide-y rounded-xl border">
          {result.rows.map((i) => (
            <li key={i.id}>
              <Link href={`/invoices/${i.id}`} className="hover:bg-accent flex items-center gap-3 px-4 py-3">
                <Receipt className="text-primary size-5 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {i.renterName ?? "—"} <span className="text-muted-foreground font-normal">· {i.number}</span>
                  </span>
                  <span className="text-muted-foreground block truncate text-sm">
                    {i.propertyName} · {i.unitName} ·{" "}
                    {i.periodStart && i.periodEnd ? `${formatBusinessDate(i.periodStart)} – ${formatBusinessDate(i.periodEnd)}` : "Charge"} · due {formatBusinessDate(i.dueDate)}
                  </span>
                </span>
                <span className="text-right text-sm">
                  <span className="block font-medium">{formatInr(i.status === "void" ? i.totalPaise : i.totalPaise - i.amountPaidPaise)}</span>
                  {i.amountPaidPaise > 0n && i.status !== "paid" && <span className="text-muted-foreground block text-xs">of {formatInr(i.totalPaise)}</span>}
                </span>
                <InvoiceStatusBadge invoice={i} today={today} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pagination basePath="/invoices" params={params} page={result.page} pageSize={result.pageSize} total={result.total} />
    </div>
  );
}
