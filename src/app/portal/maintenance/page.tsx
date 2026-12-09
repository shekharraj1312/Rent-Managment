import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Wrench } from "lucide-react";
import { requirePageRenterContext } from "@/server/auth/session";
import { db } from "@/server/db";
import { listMyTickets } from "@/features/maintenance/service";
import { CATEGORY_LABELS } from "@/features/maintenance/status";
import { TicketStatusBadge } from "@/features/maintenance/status-badge";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, LoadingState } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { formatDateIN } from "@/lib/dates";

export const metadata: Metadata = { title: "Repairs" };

export default function PortalMaintenancePage() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)]">
      <PageHeader
        title="Repairs"
        description="Tell your landlord what needs fixing and follow the progress."
        actions={
          <Button asChild>
            <Link href="/portal/maintenance/new">
              <Plus aria-hidden /> New request
            </Link>
          </Button>
        }
      />
      <Suspense fallback={<LoadingState />}>
        <Tickets />
      </Suspense>
    </div>
  );
}

async function Tickets() {
  const ctx = await requirePageRenterContext();
  const rows = await listMyTickets(db, ctx);
  if (rows.length === 0) return <EmptyState title="No repair requests" description="Something broken or leaking? Send a request and your landlord is notified." />;
  return (
    <ul className="bg-card divide-y rounded-xl border">
      {rows.map((t) => (
        <li key={t.id}>
          <Link href={`/portal/maintenance/${t.id}`} className="hover:bg-accent flex items-center gap-3 px-4 py-3">
            <Wrench className="text-primary size-5 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{t.title}</span>
              <span className="text-muted-foreground block truncate text-sm">
                {CATEGORY_LABELS[t.category]} · {t.unitName} · {formatDateIN(t.createdAt)}
              </span>
            </span>
            <TicketStatusBadge status={t.status} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
