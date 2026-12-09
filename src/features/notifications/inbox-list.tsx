import Link from "next/link";
import { formatDateTimeIN } from "@/lib/dates";
import { cn } from "@/lib/utils";

export type InboxItem = { id: string; title: string; body: string; link: string | null; readAt: Date | null; createdAt: Date; organizationName?: string };

/** In-app notifications, newest first; unread ones are highlighted. */
export function InboxList({ items }: { items: InboxItem[] }) {
  return (
    <ul className="bg-card divide-y rounded-xl border" aria-label="Notifications">
      {items.map((n) => {
        const content = (
          <>
            <span className="flex items-start gap-2">
              {!n.readAt && <span className="bg-primary mt-1.5 size-2 shrink-0 rounded-full" aria-label="Unread" />}
              <span className="min-w-0 flex-1">
                <span className={cn("block break-words", !n.readAt && "font-semibold")}>{n.title}</span>
                <span className="text-muted-foreground line-clamp-2 block text-sm break-words whitespace-pre-line">{n.body}</span>
                <span className="text-muted-foreground block text-xs">
                  {n.organizationName ? `${n.organizationName} · ` : ""}
                  {formatDateTimeIN(n.createdAt)}
                </span>
              </span>
            </span>
          </>
        );
        return (
          <li key={n.id}>
            {n.link ? (
              <Link href={n.link} className="hover:bg-accent block px-4 py-3">
                {content}
              </Link>
            ) : (
              <div className="px-4 py-3">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
