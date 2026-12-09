import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { getTenancyDetail } from "@/features/tenancies/service";
import { MoveOutForm } from "@/features/deposits/move-out-form";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, LoadingState, NoAccess } from "@/components/feedback/states";
import { Card, CardContent } from "@/components/ui/card";
import { todayIST } from "@/lib/business-dates";
import { uuidParam } from "@/lib/validation";

export const metadata: Metadata = { title: "Move out" };

export default function MoveOutPage({ params }: PageProps<"/tenancies/[tenancyId]/move-out">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <MoveOut params={params} />
    </Suspense>
  );
}

async function MoveOut({ params }: Pick<PageProps<"/tenancies/[tenancyId]/move-out">, "params">) {
  const { tenancyId } = await params;
  if (!uuidParam.safeParse(tenancyId).success) notFound();
  const ctx = await requirePageOrgContext();
  const d = await getTenancyDetail(db, ctx, tenancyId).catch(() => null);
  if (!d) notFound();
  if (!can(ctx, "tenancy:move_out")) return <NoAccess what="move-outs" />;
  const { tenancy: t, place, renters } = d;
  const today = todayIST();
  const primary = renters.find((r) => r.isPrimary) ?? renters[0];
  const back = { href: `/tenancies/${t.id}`, label: "Tenancy" };
  const header = <PageHeader title="Move out" back={back} description={`${primary?.fullName ?? "Renter"} · ${place.propertyName} · ${place.unitName}`} />;

  if (t.status !== "active" && t.status !== "notice_given") {
    return (
      <div className="max-w-2xl">
        {header}
        <EmptyState title="Move-out isn’t available" description="Only an active tenancy, or one under notice, can be moved out." />
      </div>
    );
  }
  const defaultDate = t.endDate && t.endDate < today ? t.endDate : today;
  return (
    <div className="max-w-2xl">
      {header}
      <Card>
        <CardContent className="pt-6">
          <MoveOutForm tenancyId={t.id} today={today} defaultDate={defaultDate} />
        </CardContent>
      </Card>
    </div>
  );
}
