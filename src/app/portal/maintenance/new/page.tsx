import { Suspense } from "react";
import type { Metadata } from "next";
import { requirePageRenterContext } from "@/server/auth/session";
import { db } from "@/server/db";
import { listMyTenancies } from "@/features/portal/service";
import { RaiseTicketForm } from "@/features/maintenance/ticket-forms";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, LoadingState } from "@/components/feedback/states";
import { Card, CardContent } from "@/components/ui/card";

export const metadata: Metadata = { title: "New repair request" };

export default function NewRepairPage({ searchParams }: PageProps<"/portal/maintenance/new">) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)]">
      <PageHeader title="New repair request" back={{ href: "/portal/maintenance", label: "Repairs" }} />
      <Suspense fallback={<LoadingState />}>
        <NewRepair searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewRepair({ searchParams }: Pick<PageProps<"/portal/maintenance/new">, "searchParams">) {
  const ctx = await requirePageRenterContext();
  const { tenancyId } = await searchParams;
  const homes = (await listMyTenancies(db, ctx)).filter((t) => t.status === "active" || t.status === "notice_given");
  if (homes.length === 0) return <EmptyState title="No current home" description="You can raise repair requests while your tenancy is active." />;
  const chosen = homes.filter((h) => h.id === tenancyId);
  return (
    <Card>
      <CardContent className="pt-6">
        <RaiseTicketForm homes={(chosen.length ? chosen : homes).map((h) => ({ id: h.id, label: `${h.propertyName} · ${h.unitName} (${h.organizationName})` }))} />
      </CardContent>
    </Card>
  );
}
