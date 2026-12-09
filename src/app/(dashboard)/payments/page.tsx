import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { IndianRupee } from "lucide-react";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { listPayments } from "@/features/payments/service";
import { listPaymentsQuerySchema } from "@/features/payments/validation";
import { PAYMENT_METHOD_LABELS } from "@/features/invoices/status";
import { listPropertyOptions } from "@/features/properties/service";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { EmptyState, LoadingState, NoAccess } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { formatInr } from "@/lib/money";
import { formatBusinessDate } from "@/lib/business-dates";

export const metadata: Metadata = { title: "Payments" };

export default function PaymentsPage({ searchParams }: PageProps<"/payments">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <PaymentList searchParams={searchParams} />
    </Suspense>
  );
}

async function PaymentList({ searchParams }: Pick<PageProps<"/payments">, "searchParams">) {
  const ctx = await requirePageOrgContext();
  if (!can(ctx, "payment:read")) return <NoAccess what="payments" />;
  const query = listPaymentsQuerySchema.parse(await searchParams);
  const [result, propertyOptions] = await Promise.all([listPayments(db, ctx, query), listPropertyOptions(db, ctx)]);

  return (
    <div>
      <PageHeader
        title="Payments"
        description="Money received from renters. Each payment has a receipt."
        actions={
          can(ctx, "payment:record") && (
            <Button asChild variant="secondary">
              <Link href="/tenancies?view=active">Record from a tenancy</Link>
            </Button>
          )
        }
      />
      <form method="get" className="mb-4 grid gap-2 sm:grid-cols-[1fr_auto_auto]" role="search">
        <label className="sr-only" htmlFor="q">
          Search payments
        </label>
        <Input id="q" name="q" placeholder="Search receipt, renter, mobile, unit, reference" defaultValue={query.q ?? ""} />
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
      {result.rows.length === 0 ? (
        <EmptyState
          title={query.q || query.propertyId ? "No payments match your filters" : "No payments yet"}
          description={query.q || query.propertyId ? undefined : "Open a tenancy or an invoice and choose “Record payment”."}
        />
      ) : (
        <ul className="bg-card divide-y rounded-xl border">
          {result.rows.map((p) => (
            <li key={p.id}>
              <Link href={`/payments/${p.id}`} className="hover:bg-accent flex items-center gap-3 px-4 py-3">
                <IndianRupee className="text-primary size-5 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {p.payerName ?? "—"} {p.receiptNumber && <span className="text-muted-foreground font-normal">· {p.receiptNumber}</span>}
                  </span>
                  <span className="text-muted-foreground block truncate text-sm">
                    {p.propertyName} · {p.unitName} · {formatBusinessDate(p.paidOn)} · {PAYMENT_METHOD_LABELS[p.method]}
                    {p.reference ? ` · ${p.reference}` : ""}
                  </span>
                </span>
                <span className={p.status === "reversed" ? "text-muted-foreground font-medium line-through" : "font-medium"}>{formatInr(p.amountPaise)}</span>
                {p.status === "reversed" && <Badge variant="destructive">Reversed</Badge>}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pagination basePath="/payments" params={{ q: query.q, propertyId: query.propertyId }} page={result.page} pageSize={result.pageSize} total={result.total} />
    </div>
  );
}
