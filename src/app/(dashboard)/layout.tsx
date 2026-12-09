import { Suspense } from "react";
import Link from "next/link";
import { getRenterContext, requirePageOrgContext } from "@/server/auth/session";
import { db } from "@/server/db";
import { listMyOrganizations } from "@/features/organizations/service";
import { OrgSwitcher } from "@/components/layout/org-switcher";
import { AppNav } from "@/components/layout/app-nav";
import { SignOutButton } from "@/features/auth/sign-out-buttons";
import { countStaffUnread } from "@/features/notifications/service";
import { NotificationBell } from "@/components/layout/notification-bell";

/**
 * Static header shell renders instantly; the organization switcher streams in.
 * Every page performs its own requirePageOrgContext() check — the layout is
 * never the security boundary.
 */
export default function DashboardLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="bg-card border-b">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-3 px-4 py-3">
          <Link href="/dashboard" className="text-primary font-semibold">
            RentEase
          </Link>
          <span className="text-muted-foreground" aria-hidden>
            /
          </span>
          <Suspense fallback={<span className="bg-muted h-5 w-32 animate-pulse rounded" />}>
            <CurrentOrganization />
          </Suspense>
          <div className="ml-auto flex items-center gap-1">
            <Suspense fallback={null}>
              <HeaderExtras />
            </Suspense>
            <SignOutButton />
          </div>
        </div>
        <div className="mx-auto w-full max-w-6xl overflow-x-auto px-2 pb-2">
          <AppNav />
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
    </div>
  );
}

async function CurrentOrganization() {
  const ctx = await requirePageOrgContext();
  const orgs = await listMyOrganizations(db, ctx.userId);
  return <OrgSwitcher current={ctx.organizationId} organizations={orgs} />;
}

/** Notification bell, plus a link to the renter portal for people who also rent. */
async function HeaderExtras() {
  const ctx = await requirePageOrgContext();
  const [unread, renter] = await Promise.all([countStaffUnread(db, ctx), getRenterContext()]);
  return (
    <>
      {renter && (
        <Link href="/portal" className="text-muted-foreground hover:text-foreground hidden px-2 text-sm sm:inline">
          My rentals
        </Link>
      )}
      <NotificationBell href="/notifications" unread={unread} />
    </>
  );
}
