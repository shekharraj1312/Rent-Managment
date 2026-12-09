import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageRenterContext } from "@/server/auth/session";
import { db } from "@/server/db";
import { getMyTicket } from "@/features/maintenance/service";
import { CATEGORY_LABELS } from "@/features/maintenance/status";
import { TicketStatusBadge } from "@/features/maintenance/status-badge";
import { TicketThread } from "@/features/maintenance/thread";
import { RenterReplyForm } from "@/features/maintenance/ticket-forms";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState } from "@/components/feedback/states";
import { Card, CardContent } from "@/components/ui/card";
import { uuidParam } from "@/lib/validation";

export const metadata: Metadata = { title: "Repair request" };

export default function PortalTicketPage({ params }: PageProps<"/portal/maintenance/[ticketId]">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <Ticket params={params} />
    </Suspense>
  );
}

async function Ticket({ params }: Pick<PageProps<"/portal/maintenance/[ticketId]">, "params">) {
  const { ticketId } = await params;
  if (!uuidParam.safeParse(ticketId).success) notFound();
  const ctx = await requirePageRenterContext();
  const d = await getMyTicket(db, ctx, ticketId).catch(() => null);
  if (!d) notFound();
  const t = d.ticket;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title={t.title}
        back={{ href: "/portal/maintenance", label: "Repairs" }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <TicketStatusBadge status={t.status} />
            <span>
              {d.propertyName} · {d.unitName} · {CATEGORY_LABELS[t.category]}
            </span>
          </span>
        }
      />
      <TicketThread items={d.comments} description={t.description} raisedBy={ctx.links.some((l) => l.renterId === t.raisedByRenterId) ? "You" : t.raisedByRenterId ? "Your co-renter" : "Your landlord"} raisedAt={t.createdAt} />
      {t.status === "closed" ? (
        <p className="text-muted-foreground text-sm">This request is closed. If the problem is back, send a new request.</p>
      ) : (
        <Card>
          <CardContent className="pt-6">
            <RenterReplyForm ticketId={t.id} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
