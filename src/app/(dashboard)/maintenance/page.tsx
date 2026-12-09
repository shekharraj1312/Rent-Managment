import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Wrench } from "lucide-react";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { listTickets } from "@/features/maintenance/service";
import { listTicketsQuerySchema } from "@/features/maintenance/validation";
import { CATEGORY_LABELS } from "@/features/maintenance/status";
import { PriorityBadge, TicketStatusBadge } from "@/features/maintenance/status-badge";
import { listPropertyOptions } from "@/features/properties/service";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { ViewTabs } from "@/components/layout/view-tabs";
import { EmptyState, LoadingState, NoAccess } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { formatDateIN } from "@/lib/dates";

export const metadata: Metadata = { title: "Maintenance" };

export default function MaintenancePage({ searchParams }: PageProps<"/maintenance">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <TicketList searchParams={searchParams} />
    </Suspense>
  );
}

const VIEWS = [
  { value: "active", label: "Open and in progress" },
  { value: "resolved", label: "Resolved" },
  { value: "closed", label: "Closed" },
  { value: "all", label: "All" },
] as const;

async function TicketList({ searchParams }: Pick<PageProps<"/maintenance">, "searchParams">) {
  const ctx = await requirePageOrgContext();
  if (!can(ctx, "maintenance:read")) return <NoAccess what="maintenance requests" />;
  const query = listTicketsQuerySchema.parse(await searchParams);
  const [result, propertyOptions] = await Promise.all([listTickets(db, ctx, query), listPropertyOptions(db, ctx)]);
  const view = query.view === "open" || query.view === "in_progress" ? "active" : query.view;
  const viewParam = view === "active" ? undefined : view;
  const filtered = Boolean(query.q || query.propertyId);

  return (
    <div>
      <PageHeader
        title="Maintenance"
        description="Repair requests from renters and your team."
        actions={
          can(ctx, "maintenance:create") && (
            <Button asChild>
              <Link href="/maintenance/new">
                <Plus aria-hidden /> New request
              </Link>
            </Button>
          )
        }
      />
      <ViewTabs label="Request status" current={view} tabs={VIEWS.map((v) => ({ ...v, href: v.value === "active" ? "/maintenance" : `/maintenance?view=${v.value}` }))} />
      <form method="get" className="mb-4 grid gap-2 sm:grid-cols-[1fr_auto_auto]" role="search">
        {viewParam && <input type="hidden" name="view" value={viewParam} />}
        <label className="sr-only" htmlFor="q">
          Search requests
        </label>
        <Input id="q" name="q" placeholder="Search title or unit" defaultValue={query.q ?? ""} />
        <label className="sr-only" htmlFor="propertyId">
          Property
        </label>
        <NativeSelect id="propertyId" name="propertyId" defaultValue={query.propertyId ?? ""} className="sm:w-52">
          <option value="">All properties</option>
          {propertyOptions.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </NativeSelect>
        <Button type="submit" variant="secondary">
          Filter
        </Button>
      </form>
      {result.rows.length === 0 ? (
        <EmptyState
          title={filtered ? "No requests match your filters" : view === "active" ? "No open requests" : "No requests here"}
          description={!filtered && view === "active" ? "Renters can raise requests from their portal; you can also add one yourself." : undefined}
        />
      ) : (
        <ul className="bg-card divide-y rounded-xl border">
          {result.rows.map((t) => (
            <li key={t.id}>
              <Link href={`/maintenance/${t.id}`} className="hover:bg-accent flex items-center gap-3 px-4 py-3">
                <Wrench className="text-primary size-5 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{t.title}</span>
                  <span className="text-muted-foreground block truncate text-sm">
                    {t.propertyName} · {t.unitName} · {CATEGORY_LABELS[t.category]} · {formatDateIN(t.createdAt)}
                    {t.raisedByRenter ? ` · from ${t.raisedByRenter}` : ""}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center">
                  <PriorityBadge priority={t.priority} />
                  <TicketStatusBadge status={t.status} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pagination basePath="/maintenance" params={{ q: query.q, propertyId: query.propertyId, view: viewParam }} page={result.page} pageSize={result.pageSize} total={result.total} />
    </div>
  );
}
