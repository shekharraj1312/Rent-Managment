import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { getTicket } from "@/features/maintenance/service";
import { CATEGORY_LABELS } from "@/features/maintenance/status";
import { PriorityBadge, TicketStatusBadge } from "@/features/maintenance/status-badge";
import { TicketThread } from "@/features/maintenance/thread";
import { TicketStaffActions } from "@/features/maintenance/ticket-forms";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { uuidParam } from "@/lib/validation";

export const metadata: Metadata = { title: "Maintenance request" };

export default function TicketPage({ params }: PageProps<"/maintenance/[ticketId]">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <TicketDetail params={params} />
    </Suspense>
  );
}

async function TicketDetail({ params }: Pick<PageProps<"/maintenance/[ticketId]">, "params">) {
  const { ticketId } = await params;
  if (!uuidParam.safeParse(ticketId).success) notFound();
  const ctx = await requirePageOrgContext();
  const d = await getTicket(db, ctx, ticketId).catch(() => null);
  if (!d) notFound();
  const t = d.ticket;
  return (
    <div className="grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title={t.title}
        back={{ href: "/maintenance", label: "Maintenance" }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <TicketStatusBadge status={t.status} />
            <PriorityBadge priority={t.priority} />
            <span>
              {d.propertyName} · {d.unitName} · {CATEGORY_LABELS[t.category]}
            </span>
          </span>
        }
        actions={
          can(ctx, "expense:create") && (
            <Button asChild variant="outline">
              <Link href={`/expenses/new?propertyId=${t.propertyId}&unitId=${t.unitId}&ticketId=${t.id}`}>Record expense</Link>
            </Button>
          )
        }
      />
      {t.tenancyId && (
        <p className="text-muted-foreground -mt-4 text-sm">
          Renter:{" "}
          <Link href={`/tenancies/${t.tenancyId}`} className="hover:underline">
            {d.tenancyRenter ?? "View tenancy"}
          </Link>
          . Replies and status changes are shown to them in the portal.
        </p>
      )}
      <TicketThread items={d.comments} description={t.description} raisedBy={d.raisedByRenter ?? d.raisedByName} raisedAt={t.createdAt} />
      {can(ctx, "maintenance:update") && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Update</CardTitle>
          </CardHeader>
          <CardContent>
            <TicketStaffActions ticketId={t.id} status={t.status} priority={t.priority} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
