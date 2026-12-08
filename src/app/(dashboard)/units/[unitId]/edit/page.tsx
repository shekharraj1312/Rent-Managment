import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { getAccessibleUnit } from "@/features/units/service";
import { UnitForm } from "@/features/units/unit-form";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState, NoAccess } from "@/components/feedback/states";
import { paiseToInputValue } from "@/lib/money";
import { uuidParam } from "@/lib/validation";

export const metadata: Metadata = { title: "Edit unit" };

export default function EditUnitPage({ params }: PageProps<"/units/[unitId]/edit">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <EditUnit params={params} />
    </Suspense>
  );
}

async function EditUnit({ params }: Pick<PageProps<"/units/[unitId]/edit">, "params">) {
  const { unitId } = await params;
  if (!uuidParam.safeParse(unitId).success) notFound();
  const ctx = await requirePageOrgContext();
  if (!can(ctx, "unit:update")) return <NoAccess what="editing units" />;
  const row = await getAccessibleUnit(db, ctx, unitId).catch(() => null);
  if (!row) notFound();
  const { unit: u, property: p } = row;
  return (
    <div className="max-w-2xl">
      <PageHeader title={`Edit ${u.name}`} description={p.name} back={{ href: `/units/${u.id}`, label: u.name }} />
      {p.status === "archived" ? (
        <NoAccess what="editing units of an archived property" />
      ) : (
        <UnitForm
          mode="edit"
          unitId={u.id}
          initial={{
            name: u.name,
            floor: u.floor ?? "",
            configuration: u.configuration ?? "",
            area: u.area ?? "",
            areaUnit: u.areaUnit ?? "sq_ft",
            furnishing: u.furnishing,
            expectedRent: paiseToInputValue(u.expectedRentPaise),
            defaultDeposit: paiseToInputValue(u.defaultDepositPaise),
            notes: u.notes ?? "",
          }}
        />
      )}
    </div>
  );
}
