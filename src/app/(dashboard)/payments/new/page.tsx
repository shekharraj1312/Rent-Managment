import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { getTenancyDetail } from "@/features/tenancies/service";
import { getTenancyAccount, listInvoices } from "@/features/invoices/service";
import { RecordPaymentForm } from "@/features/payments/record-payment-form";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, LoadingState, NoAccess } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { todayIST } from "@/lib/business-dates";
import { uuidParam } from "@/lib/validation";

export const metadata: Metadata = { title: "Record payment" };

export default function NewPaymentPage({ searchParams }: PageProps<"/payments/new">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <NewPayment searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function NewPayment({ searchParams }: Pick<PageProps<"/payments/new">, "searchParams">) {
  const sp = await searchParams;
  const ctx = await requirePageOrgContext();
  if (!can(ctx, "payment:record")) return <NoAccess what="recording payments" />;
  const tenancyId = one(sp.tenancyId);
  const invoiceId = one(sp.invoiceId);
  if (!tenancyId || !uuidParam.safeParse(tenancyId).success) {
    return (
      <div className="max-w-xl">
        <PageHeader title="Record payment" back={{ href: "/payments", label: "Payments" }} />
        <EmptyState
          title="Choose a tenancy first"
          description="Payments belong to a tenancy. Open the tenancy or invoice the money is for and choose “Record payment”."
          action={
            <Button asChild>
              <Link href="/tenancies?view=active">Open tenancies</Link>
            </Button>
          }
        />
      </div>
    );
  }
  const today = todayIST();
  const detail = await getTenancyDetail(db, ctx, tenancyId).catch(() => null);
  if (!detail) notFound();
  const { tenancy: t, place, renters } = detail;
  const billable = t.status === "active" || t.status === "notice_given" || t.status === "moved_out";
  const [unpaid, account] = await Promise.all([
    listInvoices(db, ctx, { view: "unpaid", q: undefined, page: 1 }, { today, tenancyId }),
    getTenancyAccount(db, ctx, tenancyId, { today }),
  ]);
  const primary = renters.find((r) => r.isPrimary) ?? renters[0];
  const openInvoices = unpaid.rows
    .map((i) => ({ id: i.id, number: i.number, dueDate: i.dueDate, balancePaise: (i.totalPaise - i.amountPaidPaise).toString() }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  return (
    <div className="max-w-xl">
      <PageHeader
        title="Record payment"
        back={{ href: `/tenancies/${t.id}`, label: "Tenancy" }}
        description={`${primary?.fullName ?? "Renter"} · ${place.propertyName} · ${place.unitName}`}
      />
      {!billable ? (
        <EmptyState title="This tenancy isn’t billed yet" description="Activate the tenancy first. Its invoices are created when it starts." />
      ) : (
        <Card>
          <CardContent className="pt-6">
            <RecordPaymentForm
              tenancyId={t.id}
              today={today}
              openInvoices={openInvoices}
              creditPaise={account.creditPaise.toString()}
              initialInvoiceId={invoiceId && openInvoices.some((i) => i.id === invoiceId) ? invoiceId : undefined}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
