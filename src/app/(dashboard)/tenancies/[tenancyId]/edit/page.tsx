import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { getTenancyDetail } from "@/features/tenancies/service";
import { listUnitOptions } from "@/features/units/service";
import { TenancyForm } from "@/features/tenancies/tenancy-form";
import { TenancyDetailsForm } from "@/features/tenancies/details-form";
import { emptyTenancyValues } from "@/features/tenancies/form-values";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState, NoAccess } from "@/components/feedback/states";
import { Alert } from "@/components/ui/alert";
import { uuidParam } from "@/lib/validation";

export const metadata: Metadata = { title: "Edit tenancy" };

const rupees = (p: bigint | null | undefined) => (p == null ? "" : String(p / 100n));

export default function EditTenancyPage({ params }: PageProps<"/tenancies/[tenancyId]/edit">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <EditTenancy params={params} />
    </Suspense>
  );
}

async function EditTenancy({ params }: Pick<PageProps<"/tenancies/[tenancyId]/edit">, "params">) {
  const { tenancyId } = await params;
  if (!uuidParam.safeParse(tenancyId).success) notFound();
  const ctx = await requirePageOrgContext();
  const detail = await getTenancyDetail(db, ctx, tenancyId).catch(() => null);
  if (!detail) notFound();
  const { tenancy: t, place, terms } = detail;
  const back = { href: `/tenancies/${t.id}`, label: `${place.propertyName} · ${place.unitName}` };
  const header = <PageHeader title="Edit tenancy" back={back} />;
  if (!can(ctx, "tenancy:update")) return <NoAccess what="editing tenancies" />;

  const common = {
    dueDay: String(t.dueDay),
    graceDays: String(t.graceDays),
    noticePeriodDays: String(t.noticePeriodDays),
    escalationPercent: t.escalationPercent ? String(Number(t.escalationPercent)) : "",
    escalationEveryMonths: t.escalationEveryMonths != null ? String(t.escalationEveryMonths) : "",
    maintenanceArrangement: t.maintenanceArrangement ?? "",
    agreementReference: t.agreementReference ?? "",
    notes: t.notes ?? "",
  };

  if (t.status === "draft") {
    const units = await listUnitOptions(db, ctx);
    const initialTerms = terms[0];
    return (
      <div className="max-w-3xl">
        {header}
        <TenancyForm
          mode="edit"
          tenancyId={t.id}
          canActivate={can(ctx, "tenancy:activate")}
          units={units.map((u) => ({ ...u, expectedRentPaise: u.expectedRentPaise?.toString() ?? null, defaultDepositPaise: u.defaultDepositPaise?.toString() ?? null }))}
          renterOptions={[]}
          initial={emptyTenancyValues({
            ...common,
            unitId: t.unitId,
            startDate: t.startDate,
            endDate: t.endDate ?? "",
            billingStartsOn: t.billingStartsOn ?? "",
            rent: rupees(initialTerms?.rentPaise),
            maintenanceCharge: rupees(initialTerms?.maintenanceChargePaise),
            deposit: rupees(t.depositAgreedPaise),
            billingPeriod: t.billingPeriod,
            firstPeriodRule: t.firstPeriodRule,
          })}
        />
      </div>
    );
  }

  if (!["scheduled", "active", "notice_given", "pending_approval"].includes(t.status)) {
    return (
      <div className="max-w-3xl">
        {header}
        <Alert>This tenancy has ended and can no longer be edited.</Alert>
      </div>
    );
  }
  return (
    <div className="max-w-3xl">
      {header}
      <TenancyDetailsForm tenancyId={t.id} initial={common} />
    </div>
  );
}
