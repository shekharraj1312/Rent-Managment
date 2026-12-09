import { Suspense } from "react";
import type { Metadata } from "next";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { listTicketUnitOptions } from "@/features/maintenance/service";
import { NewTicketForm } from "@/features/maintenance/ticket-forms";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, LoadingState, NoAccess } from "@/components/feedback/states";
import { Card, CardContent } from "@/components/ui/card";

export const metadata: Metadata = { title: "New maintenance request" };

export default function NewTicketPage({ searchParams }: PageProps<"/maintenance/new">) {
  return (
    <div className="max-w-xl">
      <PageHeader title="New maintenance request" back={{ href: "/maintenance", label: "Maintenance" }} />
      <Suspense fallback={<LoadingState />}>
        <NewTicket searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewTicket({ searchParams }: Pick<PageProps<"/maintenance/new">, "searchParams">) {
  const ctx = await requirePageOrgContext();
  if (!can(ctx, "maintenance:create")) return <NoAccess what="creating maintenance requests" />;
  const { unitId } = await searchParams;
  const units = await listTicketUnitOptions(db, ctx);
  if (units.length === 0) return <EmptyState title="No units yet" description="Add a property and its units first." />;
  return (
    <Card>
      <CardContent className="pt-6">
        <NewTicketForm units={units} defaultUnitId={typeof unitId === "string" && units.some((u) => u.id === unitId) ? unitId : undefined} />
      </CardContent>
    </Card>
  );
}
