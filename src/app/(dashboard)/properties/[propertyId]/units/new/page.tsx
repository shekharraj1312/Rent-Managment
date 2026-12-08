import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { getAccessibleProperty } from "@/features/properties/service";
import { UnitForm } from "@/features/units/unit-form";
import { emptyUnitValues } from "@/features/units/form-values";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState, NoAccess } from "@/components/feedback/states";
import { uuidParam } from "@/lib/validation";

export const metadata: Metadata = { title: "Add unit" };

export default function NewUnitPage({ params }: PageProps<"/properties/[propertyId]/units/new">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <NewUnit params={params} />
    </Suspense>
  );
}

async function NewUnit({ params }: Pick<PageProps<"/properties/[propertyId]/units/new">, "params">) {
  const { propertyId } = await params;
  if (!uuidParam.safeParse(propertyId).success) notFound();
  const ctx = await requirePageOrgContext();
  if (!can(ctx, "unit:create")) return <NoAccess what="adding units" />;
  const p = await getAccessibleProperty(db, ctx, propertyId).catch(() => null);
  if (!p) notFound();
  return (
    <div className="max-w-2xl">
      <PageHeader title="Add unit" description={p.name} back={{ href: `/properties/${p.id}`, label: p.name }} />
      {p.status === "archived" ? <NoAccess what="adding units to an archived property" /> : <UnitForm mode="create" propertyId={p.id} initial={emptyUnitValues} addAnother />}
    </div>
  );
}
