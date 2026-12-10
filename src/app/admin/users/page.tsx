import { Suspense } from "react";
import type { Metadata } from "next";
import { requirePagePlatformAdmin } from "@/server/auth/session";
import { db } from "@/server/db";
import { ADMIN_PAGE_SIZE, listUsersForAdmin } from "@/features/admin/service";
import { adminListQuerySchema } from "@/features/admin/validation";
import { StatusControl } from "@/features/admin/status-control";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { EmptyState, LoadingState } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { formatDateIN, formatDateTimeIN } from "@/lib/dates";

export const metadata: Metadata = { title: "Users · Platform admin" };

export default function AdminUsersPage({ searchParams }: PageProps<"/admin/users">) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <PageHeader title="Users" description="Logins with masked contact details, for abuse review. Search by full mobile number or name." />
      <Suspense fallback={<LoadingState />}>
        <Users searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Users({ searchParams }: Pick<PageProps<"/admin/users">, "searchParams">) {
  const admin = await requirePagePlatformAdmin();
  const q = adminListQuerySchema.parse(await searchParams);
  const { rows, total } = await listUsersForAdmin(db, admin, q);
  return (
    <>
      <form className="flex gap-2" role="search">
        <label htmlFor="user-q" className="sr-only">
          Search users
        </label>
        <Input id="user-q" name="q" defaultValue={q.q} placeholder="Mobile number or name" className="max-w-xs" />
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      {rows.length === 0 ? (
        <EmptyState title="No users found" />
      ) : (
        <ul className="grid gap-3">
          {rows.map((u) => (
            <li key={u.id} className="bg-card grid gap-2 rounded-xl border p-4" data-testid="admin-user">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{u.name || "No name yet"}</span>
                {u.role === "admin" && <Badge>Platform admin</Badge>}
                {u.banned ? <Badge variant="destructive">Suspended</Badge> : <Badge variant="success">Active</Badge>}
              </div>
              <p className="text-muted-foreground text-sm">
                {[u.mobile, u.email].filter(Boolean).join(" · ") || "No contact details"} · joined {formatDateIN(u.created_at)} · last seen{" "}
                {u.last_seen ? formatDateTimeIN(u.last_seen) : "never"}
              </p>
              <p className="text-sm">
                {u.organizations} organizations · {u.portal_links} renter portal links
              </p>
              {u.banned && u.ban_reason && <p className="text-destructive text-sm">Reason: {u.ban_reason}</p>}
              {u.role !== "admin" && <StatusControl kind="user" id={u.id} name={u.name || "this user"} suspended={Boolean(u.banned)} />}
            </li>
          ))}
        </ul>
      )}
      <Pagination basePath="/admin/users" params={{ q: q.q }} page={q.page} pageSize={ADMIN_PAGE_SIZE} total={total} />
    </>
  );
}
