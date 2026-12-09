import { Suspense } from "react";
import type { Metadata } from "next";
import { requirePageRenterContext } from "@/server/auth/session";
import { db } from "@/server/db";
import { listRenterInbox } from "@/features/notifications/service";
import { InboxList } from "@/features/notifications/inbox-list";
import { MarkAllReadButton } from "@/features/notifications/inbox-buttons";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, LoadingState } from "@/components/feedback/states";

export const metadata: Metadata = { title: "Notifications" };

export default function PortalNotificationsPage() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)]">
      <PageHeader title="Notifications" back={{ href: "/portal", label: "My rentals" }} />
      <Suspense fallback={<LoadingState />}>
        <Inbox />
      </Suspense>
    </div>
  );
}

async function Inbox() {
  const ctx = await requirePageRenterContext();
  const items = await listRenterInbox(db, ctx);
  if (items.length === 0) return <EmptyState title="No notifications yet" description="Rent reminders, receipts and repair updates appear here." />;
  return (
    <div>
      {items.some((i) => !i.readAt) && (
        <div className="mb-3 flex justify-end">
          <MarkAllReadButton audience="renter" />
        </div>
      )}
      <InboxList items={items} />
    </div>
  );
}
