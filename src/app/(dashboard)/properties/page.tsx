import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Building2, MapPin, Plus } from "lucide-react";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { isPropertyScoped } from "@/server/permissions/property-scope";
import { db } from "@/server/db";
import { listProperties, listPropertyCities } from "@/features/properties/service";
import { listPropertiesQuerySchema } from "@/features/properties/validation";
import { PROPERTY_TYPE_LABELS, PROPERTY_TYPES } from "@/features/properties/constants";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { EmptyState, LoadingState, NoAccess } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Properties" };

export default function PropertiesPage({ searchParams }: PageProps<"/properties">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <PropertiesList searchParams={searchParams} />
    </Suspense>
  );
}

async function PropertiesList({ searchParams }: Pick<PageProps<"/properties">, "searchParams">) {
  const ctx = await requirePageOrgContext();
  if (!can(ctx, "property:read")) return <NoAccess what="properties" />;
  const query = listPropertiesQuerySchema.parse(await searchParams);
  const [result, cities] = await Promise.all([listProperties(db, ctx, query), listPropertyCities(db, ctx)]);
  const canCreate = can(ctx, "property:create");
  const filtered = !!(query.q || query.city || query.type);
  const params = { q: query.q, city: query.city, type: query.type, status: query.status === "active" ? undefined : query.status };

  return (
    <div>
      <PageHeader
        title="Properties"
        description={isPropertyScoped(ctx) ? "Properties assigned to you." : undefined}
        actions={
          canCreate && (
            <Button asChild>
              <Link href="/properties/new">
                <Plus aria-hidden /> Add property
              </Link>
            </Button>
          )
        }
      />

      <div className="mb-4 flex gap-1 border-b" role="tablist" aria-label="Property status">
        {(["active", "archived"] as const).map((s) => (
          <Link
            key={s}
            href={s === "active" ? "/properties" : "/properties?status=archived"}
            role="tab"
            aria-selected={query.status === s}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium",
              query.status === s ? "border-primary text-foreground" : "text-muted-foreground border-transparent",
            )}
          >
            {s === "active" ? "Active" : "Archived"}
          </Link>
        ))}
      </div>

      <form method="get" className="mb-4 grid gap-2 sm:grid-cols-[1fr_auto_auto_auto]" role="search">
        {query.status === "archived" && <input type="hidden" name="status" value="archived" />}
        <label className="sr-only" htmlFor="q">
          Search properties
        </label>
        <Input id="q" name="q" placeholder="Search name, locality or address" defaultValue={query.q ?? ""} />
        <label className="sr-only" htmlFor="city">
          City
        </label>
        <NativeSelect id="city" name="city" defaultValue={query.city ?? ""} className="sm:w-40">
          <option value="">All cities</option>
          {cities.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </NativeSelect>
        <label className="sr-only" htmlFor="type">
          Type
        </label>
        <NativeSelect id="type" name="type" defaultValue={query.type ?? ""} className="sm:w-48">
          <option value="">All types</option>
          {PROPERTY_TYPES.map((t) => (
            <option key={t} value={t}>
              {PROPERTY_TYPE_LABELS[t]}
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
            title="No properties match your filters"
            action={
              <Button asChild variant="outline" size="sm">
                <Link href="/properties">Clear filters</Link>
              </Button>
            }
          />
        ) : query.status === "archived" ? (
          <EmptyState title="No archived properties" />
        ) : (
          <EmptyState
            title={isPropertyScoped(ctx) ? "No properties assigned to you yet" : "No properties yet"}
            description={
              isPropertyScoped(ctx)
                ? "Ask an owner or admin to assign properties to you."
                : "Add your first house, building or shop to start tracking tenants and rent."
            }
            action={
              canCreate && (
                <Button asChild>
                  <Link href="/properties/new">
                    <Plus aria-hidden /> Add property
                  </Link>
                </Button>
              )
            }
          />
        )
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {result.rows.map((p) => (
            <li key={p.id}>
              <Link href={`/properties/${p.id}`} className="bg-card hover:border-primary/50 flex h-full flex-col gap-2 rounded-xl border p-4 transition-colors">
                <div className="flex items-start gap-3">
                  <Building2 className="text-primary mt-0.5 size-5 shrink-0" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{p.name}</p>
                    <p className="text-muted-foreground flex items-center gap-1 text-sm">
                      <MapPin className="size-3.5" aria-hidden />
                      {[p.locality, p.city].filter(Boolean).join(", ")}
                    </p>
                  </div>
                  <Badge variant="secondary">{PROPERTY_TYPE_LABELS[p.type]}</Badge>
                </div>
                <p className="text-sm">
                  {p.units === 0 ? (
                    <span className="text-muted-foreground">No units yet</span>
                  ) : (
                    <>
                      <span className="font-medium">{p.units}</span> {p.units === 1 ? "unit" : "units"} ·{" "}
                      <span className="text-success">{p.occupied} occupied</span> ·{" "}
                      <span className="text-[oklch(0.45_0.12_70)]">{p.vacant} vacant</span>
                    </>
                  )}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pagination basePath="/properties" params={params} page={result.page} pageSize={result.pageSize} total={result.total} />
    </div>
  );
}
