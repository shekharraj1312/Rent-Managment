import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { listUnits } from "@/features/units/service";
import { listPropertyOptions } from "@/features/properties/service";
import { listUnitsQuerySchema } from "@/features/units/validation";
import { UNIT_STATUS_LABELS, UNIT_STATUSES } from "@/features/units/constants";
import { UnitStatusBadge } from "@/features/units/unit-status-badge";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { EmptyState, LoadingState, NoAccess } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { formatInr } from "@/lib/money";

export const metadata: Metadata = { title: "Units" };

export default function UnitsPage({ searchParams }: PageProps<"/units">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <UnitsList searchParams={searchParams} />
    </Suspense>
  );
}

async function UnitsList({ searchParams }: Pick<PageProps<"/units">, "searchParams">) {
  const ctx = await requirePageOrgContext();
  if (!can(ctx, "unit:read")) return <NoAccess what="units" />;
  const query = listUnitsQuerySchema.parse(await searchParams);
  const [result, propertyOptions] = await Promise.all([listUnits(db, ctx, query), listPropertyOptions(db, ctx, { includeArchived: true })]);
  const filtered = !!(query.q || query.propertyId || query.status);

  return (
    <div>
      <PageHeader title="Units" description="Every room, flat, floor and shop across your properties. Add units from a property's page." />
      <form method="get" className="mb-4 grid gap-2 sm:grid-cols-[1fr_auto_auto_auto]" role="search">
        <label htmlFor="q" className="sr-only">
          Search units
        </label>
        <Input id="q" name="q" placeholder="Search unit, configuration or property" defaultValue={query.q ?? ""} />
        <label htmlFor="propertyId" className="sr-only">
          Property
        </label>
        <NativeSelect id="propertyId" name="propertyId" defaultValue={query.propertyId ?? ""} className="sm:w-52">
          <option value="">All properties</option>
          {propertyOptions.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.status === "archived" ? " (archived)" : ""}
            </option>
          ))}
        </NativeSelect>
        <label htmlFor="status" className="sr-only">
          Status
        </label>
        <NativeSelect id="status" name="status" defaultValue={query.status ?? ""} className="sm:w-44">
          <option value="">All statuses</option>
          {UNIT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {UNIT_STATUS_LABELS[s]}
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
            title="No units match your filters"
            action={
              <Button asChild variant="outline" size="sm">
                <Link href="/units">Clear filters</Link>
              </Button>
            }
          />
        ) : (
          <EmptyState
            title="No units yet"
            description="Open a property and use “Add unit” to add rooms, flats or shops."
            action={
              <Button asChild variant="outline">
                <Link href="/properties">Go to properties</Link>
              </Button>
            }
          />
        )
      ) : (
        <ul className="bg-card divide-y rounded-xl border">
          {result.rows.map((u) => (
            <li key={u.id}>
              <Link href={`/units/${u.id}`} className="hover:bg-accent flex items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">
                    {u.name} <span className="text-muted-foreground font-normal">· {u.propertyName}</span>
                  </span>
                  <span className="text-muted-foreground block text-sm">
                    {[u.configuration, u.floor && `Floor ${u.floor}`, u.expectedRentPaise != null && `${formatInr(u.expectedRentPaise)}/month`]
                      .filter(Boolean)
                      .join(" · ") || "—"}
                  </span>
                </span>
                <UnitStatusBadge status={u.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pagination
        basePath="/units"
        params={{ q: query.q, propertyId: query.propertyId, status: query.status }}
        page={result.page}
        pageSize={result.pageSize}
        total={result.total}
      />
    </div>
  );
}
