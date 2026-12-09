import Link from "next/link";
import { Bell } from "lucide-react";

/** Header bell with the unread count (server-rendered; refreshed on navigation). */
export function NotificationBell({ href, unread }: { href: string; unread: number }) {
  const label = unread ? `Notifications, ${unread} unread` : "Notifications";
  return (
    <Link href={href} aria-label={label} title={label} className="hover:bg-accent relative inline-flex size-9 items-center justify-center rounded-md">
      <Bell className="size-5" aria-hidden />
      {unread > 0 && (
        <span className="bg-destructive absolute -top-0.5 -right-0.5 min-w-5 rounded-full px-1 text-center text-[11px] leading-5 font-semibold text-white" aria-hidden>
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </Link>
  );
}
