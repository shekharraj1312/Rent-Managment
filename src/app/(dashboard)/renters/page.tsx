import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Plus, UserRound } from "lucide-react";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { isPropertyScoped } from "@/server/permissions/property-scope";
import { db } from "@/server/db";
import { listRenters } from "@/features/renters/service";
import { listRentersQuerySchema } from "@/features/renters/validation";
import { VERIFICATION_LABELS } from "@/features/renters/constants";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { EmptyState, LoadingState, NoAccess } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { formatIndianMobile } from "@/lib/phone";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Renters" };

export default function RentersPage({ searchParams }: PageProps<"/renters">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <RentersList searchParams={searchParams} />
    </Suspense>
  );
}

async function RentersList({ searchParams }: Pick<PageProps<"/renters">, "searchParams">) {
  const ctx = await requirePageOrgContext();
  if (!can(ctx, "renter:read")) return <NoAccess what="renters" />;
  const query = listRentersQuerySchema.parse(await searchParams);
  const result = await listRenters(db, ctx, query);
  const canCreate = can(ctx, "renter:create");
  const params = { q: query.q, status: query.status === "active" ? undefined : query.status };

  return (
    <div>
      <PageHeader
        title="Renters"
        description={isPropertyScoped(ctx) ? "Renters in your assigned properties, and renters you added." : "Everyone who rents from you, current and past."}
        actions={
          canCreate && (
            <Button asChild>
              <Link href="/renters/new">
                <Plus aria-hidden /> Add renter
              </Link>
            </Button>
          )
        }
      />
      <div className="mb-4 flex gap-1 border-b" role="tablist" aria-label="Renter status">
        {(["active", "archived"] as const).map((s) => (
          <Link
            key={s}
            href={s === "active" ? "/renters" : "/renters?status=archived"}
            role="tab"
            aria-selected={query.status === s}
            className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium", query.status === s ? "border-primary text-foreground" : "text-muted-foreground border-transparent")}
          >
            {s === "active" ? "Active" : "Archived"}
          </Link>
        ))}
      </div>
      <form method="get" className="mb-4 grid gap-2 sm:grid-cols-[1fr_auto]" role="search">
        {query.status === "archived" && <input type="hidden" name="status" value="archived" />}
        <label className="sr-only" htmlFor="q">
          Search renters
        </label>
        <Input id="q" name="q" placeholder="Search name, mobile or email" defaultValue={query.q ?? ""} />
        <Button type="submit" variant="secondary">
          Search
        </Button>
      </form>

      {result.rows.length === 0 ? (
        query.q ? (
          <EmptyState
            title="No renters match your search"
            action={
              <Button asChild variant="outline" size="sm">
                <Link href="/renters">Clear search</Link>
              </Button>
            }
          />
        ) : query.status === "archived" ? (
          <EmptyState title="No archived renters" />
        ) : (
          <EmptyState
            title="No renters yet"
            description="Add a renter here, or while starting a tenancy on a unit."
            action={
              canCreate && (
                <Button asChild>
                  <Link href="/renters/new">
                    <Plus aria-hidden /> Add renter
                  </Link>
                </Button>
              )
            }
          />
        )
      ) : (
        <ul className="bg-card divide-y rounded-xl border">
          {result.rows.map((r) => (
            <li key={r.id}>
              <Link href={`/renters/${r.id}`} className="hover:bg-accent flex items-center gap-3 px-4 py-3">
                <UserRound className="text-primary size-5 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{r.fullName}</span>
                  <span className="text-muted-foreground block truncate text-sm">
                    {formatIndianMobile(r.phoneNumber)}
                    {r.currentHome ? ` · ${r.currentHome}` : " · No current tenancy"}
                  </span>
                </span>
                {r.verificationStatus === "verified" && <Badge variant="success">{VERIFICATION_LABELS.verified}</Badge>}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pagination basePath="/renters" params={params} page={result.page} pageSize={result.pageSize} total={result.total} />
    </div>
  );
}
