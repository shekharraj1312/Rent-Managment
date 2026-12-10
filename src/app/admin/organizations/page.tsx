import { Suspense } from "react";
import type { Metadata } from "next";
import { requirePagePlatformAdmin } from "@/server/auth/session";
import { db } from "@/server/db";
import { ADMIN_PAGE_SIZE, listOrganizationsForAdmin } from "@/features/admin/service";
import { adminListQuerySchema } from "@/features/admin/validation";
import { StatusControl } from "@/features/admin/status-control";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { EmptyState, LoadingState } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { formatDateIN, formatDateTimeIN } from "@/lib/dates";

export const metadata: Metadata = { title: "Organizations · Platform admin" };

export default function AdminOrganizationsPage({ searchParams }: PageProps<"/admin/organizations">) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <PageHeader title="Organizations" description="Activity counts and account status. Customer records are not shown." />
      <Suspense fallback={<LoadingState />}>
        <Organizations searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Organizations({ searchParams }: Pick<PageProps<"/admin/organizations">, "searchParams">) {
  const admin = await requirePagePlatformAdmin();
  const q = adminListQuerySchema.parse(await searchParams);
  const { rows, total } = await listOrganizationsForAdmin(db, admin, q);
  return (
    <>
      <form className="flex gap-2" role="search">
        <label htmlFor="org-q" className="sr-only">
          Search organizations
        </label>
        <Input id="org-q" name="q" defaultValue={q.q} placeholder="Organization name" className="max-w-xs" />
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      {rows.length === 0 ? (
        <EmptyState title="No organizations found" />
      ) : (
        <ul className="grid gap-3">
          {rows.map((o) => (
            <li key={o.id} className="bg-card grid gap-2 rounded-xl border p-4" data-testid="admin-org">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{o.name}</span>
                {o.is_demo && <Badge variant="secondary">Demo</Badge>}
                {o.suspended_at ? <Badge variant="destructive">Suspended</Badge> : <Badge variant="success">Active</Badge>}
              </div>
              <p className="text-muted-foreground text-sm">
                {o.city ?? "City not set"} · created {formatDateIN(o.created_at)} · last activity {o.last_activity ? formatDateTimeIN(o.last_activity) : "none"}
              </p>
              <p className="text-sm">
                {o.members} members · {o.properties} properties · {o.units} units · {o.active_tenancies} active tenancies
              </p>
              {o.suspended_at && (
                <p className="text-destructive text-sm">
                  Suspended {formatDateTimeIN(o.suspended_at)}: {o.suspended_reason}
                </p>
              )}
              <StatusControl kind="organization" id={o.id} name={o.name} suspended={Boolean(o.suspended_at)} />
            </li>
          ))}
        </ul>
      )}
      <Pagination basePath="/admin/organizations" params={{ q: q.q }} page={q.page} pageSize={ADMIN_PAGE_SIZE} total={total} />
    </>
  );
}
