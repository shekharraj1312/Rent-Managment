import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { FileSignature, Plus } from "lucide-react";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { listTenancies } from "@/features/tenancies/service";
import { listTenanciesQuerySchema } from "@/features/tenancies/validation";
import { TenancyStatusBadge } from "@/features/tenancies/tenancy-status-badge";
import { listPropertyOptions } from "@/features/properties/service";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { EmptyState, LoadingState, NoAccess } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { formatInr } from "@/lib/money";
import { formatBusinessDate, todayIST } from "@/lib/business-dates";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Tenancies" };

const VIEWS = [
  { key: "current", label: "Current" },
  { key: "draft", label: "Drafts" },
  { key: "past", label: "Past" },
] as const;

export default function TenanciesPage({ searchParams }: PageProps<"/tenancies">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <TenanciesList searchParams={searchParams} />
    </Suspense>
  );
}

async function TenanciesList({ searchParams }: Pick<PageProps<"/tenancies">, "searchParams">) {
  const ctx = await requirePageOrgContext();
  if (!can(ctx, "tenancy:read")) return <NoAccess what="tenancies" />;
  const query = listTenanciesQuerySchema.parse(await searchParams);
  const today = todayIST();
  const [result, propertyOptions] = await Promise.all([listTenancies(db, ctx, query, { today }), listPropertyOptions(db, ctx)]);
  const canCreate = can(ctx, "tenancy:create");
  const params = { q: query.q, propertyId: query.propertyId, view: query.view === "current" ? undefined : query.view };
  const filtered = !!(query.q || query.propertyId);

  return (
    <div>
      <PageHeader
        title="Tenancies"
        description="Who rents which unit, for how long and at what rent."
        actions={
          canCreate && (
            <Button asChild>
              <Link href="/tenancies/new">
                <Plus aria-hidden /> New tenancy
              </Link>
            </Button>
          )
        }
      />
      <div className="mb-4 flex gap-1 border-b" role="tablist" aria-label="Tenancy view">
        {VIEWS.map((v) => (
          <Link
            key={v.key}
            href={v.key === "current" ? "/tenancies" : `/tenancies?view=${v.key}`}
            role="tab"
            aria-selected={query.view === v.key}
            className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium", query.view === v.key ? "border-primary text-foreground" : "text-muted-foreground border-transparent")}
          >
            {v.label}
          </Link>
        ))}
      </div>
      <form method="get" className="mb-4 grid gap-2 sm:grid-cols-[1fr_auto_auto]" role="search">
        {query.view !== "current" && <input type="hidden" name="view" value={query.view} />}
        <label className="sr-only" htmlFor="q">
          Search tenancies
        </label>
        <Input id="q" name="q" placeholder="Search renter, mobile, unit or property" defaultValue={query.q ?? ""} />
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
        filtered ? (
          <EmptyState
            title="No tenancies match your filters"
            action={
              <Button asChild variant="outline" size="sm">
                <Link href={query.view === "current" ? "/tenancies" : `/tenancies?view=${query.view}`}>Clear filters</Link>
              </Button>
            }
          />
        ) : (
          <EmptyState
            title={query.view === "current" ? "No current tenancies" : query.view === "draft" ? "No drafts" : "No past tenancies"}
            description={query.view === "current" ? "Start a tenancy from a vacant unit, or with New tenancy." : undefined}
            action={
              query.view === "current" &&
              canCreate && (
                <Button asChild>
                  <Link href="/tenancies/new">
                    <Plus aria-hidden /> New tenancy
                  </Link>
                </Button>
              )
            }
          />
        )
      ) : (
        <ul className="bg-card divide-y rounded-xl border">
          {result.rows.map((t) => (
            <li key={t.id}>
              <Link href={`/tenancies/${t.id}`} className="hover:bg-accent flex items-center gap-3 px-4 py-3">
                <FileSignature className="text-primary size-5 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{t.primaryRenter ?? "—"}</span>
                  <span className="text-muted-foreground block truncate text-sm">
                    {t.propertyName} · {t.unitName} · {formatBusinessDate(t.startDate)} – {t.endDate ? formatBusinessDate(t.endDate) : "ongoing"}
                  </span>
                </span>
                <span className="hidden text-right text-sm sm:block">{t.currentRentPaise != null && `${formatInr(t.currentRentPaise)}/mo`}</span>
                <TenancyStatusBadge tenancy={t} today={today} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pagination basePath="/tenancies" params={params} page={result.page} pageSize={result.pageSize} total={result.total} />
    </div>
  );
}
