import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { listNotificationLog, listStaffInbox } from "@/features/notifications/service";
import { InboxList } from "@/features/notifications/inbox-list";
import { MarkAllReadButton, RetryFailedButton } from "@/features/notifications/inbox-buttons";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { ViewTabs } from "@/components/layout/view-tabs";
import { EmptyState, LoadingState } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { formatDateTimeIN } from "@/lib/dates";

export const metadata: Metadata = { title: "Notifications" };

const querySchema = z.object({
  view: z.enum(["inbox", "sent", "failed"]).catch("inbox"),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

const KIND_LABELS: Record<string, string> = {
  rent_due_soon: "Rent due soon",
  rent_due_today: "Rent due today",
  rent_overdue: "Rent overdue",
  manual_reminder: "Reminder",
  payment_received: "Receipt",
  maintenance_raised: "Maintenance",
  maintenance_updated: "Maintenance update",
  portal_invitation: "Portal invitation",
};

export default function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  return (
    <div className="grid max-w-3xl grid-cols-[minmax(0,1fr)]">
      <PageHeader title="Notifications" description="Updates for you, and the reminders and receipts sent to renters." />
      <Suspense fallback={<LoadingState />}>
        <Notifications searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Notifications({ searchParams }: Pick<PageProps<"/notifications">, "searchParams">) {
  const ctx = await requirePageOrgContext();
  const query = querySchema.parse(await searchParams);
  const canLog = can(ctx, "notification:read");
  const view = canLog ? query.view : "inbox";
  const tabs = canLog && (
    <ViewTabs
      label="Notifications view"
      current={view}
      tabs={[
        { value: "inbox", label: "For you", href: "/notifications" },
        { value: "sent", label: "Sent to renters", href: "/notifications?view=sent" },
        { value: "failed", label: "Failed", href: "/notifications?view=failed" },
      ]}
    />
  );

  if (view === "inbox") {
    const items = await listStaffInbox(db, ctx);
    return (
      <div>
        {tabs}
        {items.length === 0 ? (
          <EmptyState title="No notifications yet" description="New maintenance requests and renter messages show up here." />
        ) : (
          <>
            {items.some((i) => !i.readAt) && (
              <div className="mb-3 flex justify-end">
                <MarkAllReadButton audience="staff" />
              </div>
            )}
            <InboxList items={items} />
          </>
        )}
      </div>
    );
  }

  const log = await listNotificationLog(db, ctx, { view: view === "failed" ? "failed" : "all", page: query.page });
  return (
    <div>
      {tabs}
      {view === "failed" && log.total > 0 && can(ctx, "notification:send") && (
        <div className="mb-3">
          <RetryFailedButton />
        </div>
      )}
      {log.rows.length === 0 ? (
        <EmptyState
          title={view === "failed" ? "No failed messages" : "Nothing sent yet"}
          description={view === "failed" ? undefined : "Automatic reminders, receipts and maintenance updates to renters are listed here."}
        />
      ) : (
        <ul className="bg-card divide-y rounded-xl border text-sm">
          {log.rows.map((r) => (
            <li key={r.id} className="grid gap-1 px-4 py-3">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{r.renterName ?? "Renter"}</span>
                <Badge variant="secondary">{KIND_LABELS[r.kind] ?? r.kind}</Badge>
                <Badge variant={r.status === "failed" ? "destructive" : r.status === "pending" ? "warning" : "outline"}>
                  {r.channel === "email" ? "Email" : "Portal"} · {r.status === "sent" ? (r.channel === "in_app" ? (r.readAt ? "read" : "delivered") : "sent") : r.status}
                </Badge>
              </span>
              <span className="break-words">{r.title}</span>
              <span className="text-muted-foreground text-xs break-words">
                {formatDateTimeIN(r.createdAt)}
                {r.toAddress ? ` · ${r.toAddress}` : ""}
                {r.status === "failed" && ` · ${r.attempts} attempts${r.error ? ` · ${r.error}` : ""}`}
                {r.invoiceId && (
                  <>
                    {" · "}
                    <Link href={`/invoices/${r.invoiceId}`} className="hover:underline">
                      Invoice
                    </Link>
                  </>
                )}
                {r.ticketId && (
                  <>
                    {" · "}
                    <Link href={`/maintenance/${r.ticketId}`} className="hover:underline">
                      Request
                    </Link>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <Pagination basePath="/notifications" params={{ view }} page={log.page} pageSize={log.pageSize} total={log.total} />
    </div>
  );
}
