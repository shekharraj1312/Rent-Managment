import { Suspense } from "react";
import Link from "next/link";
import { db } from "@/server/db";
import { getRenterContext } from "@/server/auth/session";
import { countRenterUnread } from "@/features/notifications/service";
import { listMyOrganizations } from "@/features/organizations/service";
import { SignOutButton } from "@/features/auth/sign-out-buttons";
import { NotificationBell } from "@/components/layout/notification-bell";
import { PortalNav } from "@/components/layout/portal-nav";

/**
 * Renter portal shell (mobile first). Every portal page performs its own
 * requirePageRenterContext() check; the layout is never the security boundary.
 */
export default function PortalLayout({ children }: LayoutProps<"/portal">) {
  return (
    <div className="flex min-h-full flex-1 flex-col pb-16 sm:pb-0">
      <header className="bg-card border-b">
        <div className="mx-auto flex w-full max-w-3xl items-center gap-2 px-4 py-3">
          <Link href="/portal" className="text-primary font-semibold">
            RentEase
          </Link>
          <span className="text-muted-foreground text-sm">My rentals</span>
          <div className="ml-auto flex items-center gap-1">
            <Suspense fallback={null}>
              <HeaderExtras />
            </Suspense>
            <SignOutButton />
          </div>
        </div>
        <div className="mx-auto hidden w-full max-w-3xl px-4 sm:block">
          <PortalNav />
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6">{children}</main>
      <div className="bg-card fixed inset-x-0 bottom-0 z-10 border-t sm:hidden">
        <PortalNav />
      </div>
    </div>
  );
}

async function HeaderExtras() {
  const ctx = await getRenterContext();
  if (!ctx) return null;
  const [unread, orgs] = await Promise.all([countRenterUnread(db, ctx), listMyOrganizations(db, ctx.userId)]);
  return (
    <>
      {orgs.length > 0 && (
        <Link href="/dashboard" className="text-muted-foreground hover:text-foreground hidden px-2 text-sm sm:inline">
          Landlord view
        </Link>
      )}
      <NotificationBell href="/portal/notifications" unread={unread} />
    </>
  );
}
