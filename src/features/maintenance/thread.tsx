import { Lock } from "lucide-react";
import { formatDateTimeIN } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { STATUS_LABELS, type MaintenanceStatus } from "./status";

export type ThreadItem = {
  id: string;
  kind: "comment" | "status_change";
  body: string | null;
  fromStatus: MaintenanceStatus | null;
  toStatus: MaintenanceStatus | null;
  internal: boolean;
  createdAt: Date;
  authorName: string | null;
  byRenter: boolean;
};

/** The request's history: messages and status changes, oldest first. Append-only. */
export function TicketThread({ items, description, raisedBy, raisedAt }: { items: ThreadItem[]; description: string | null; raisedBy: string; raisedAt: Date }) {
  return (
    <ol className="grid gap-3" aria-label="History">
      <li className="bg-card rounded-lg border p-3 text-sm">
        <p className="text-muted-foreground text-xs">
          {raisedBy} raised this · {formatDateTimeIN(raisedAt)}
        </p>
        {description ? <p className="mt-1 whitespace-pre-wrap break-words">{description}</p> : <p className="text-muted-foreground mt-1">No details given.</p>}
      </li>
      {items.map((c) => (
        <li
          key={c.id}
          className={cn("rounded-lg border p-3 text-sm", c.internal ? "border-dashed bg-[oklch(0.97_0.03_90)]" : c.byRenter ? "bg-accent/40" : "bg-card")}
        >
          <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 text-xs">
            <span>{c.authorName ?? "Someone"}</span>
            <span>· {formatDateTimeIN(c.createdAt)}</span>
            {c.internal && (
              <span className="flex items-center gap-1 font-medium">
                <Lock className="size-3" aria-hidden /> Internal note, not shown to the renter
              </span>
            )}
          </p>
          {c.kind === "status_change" && c.toStatus && (
            <p className="mt-1 font-medium">
              {c.fromStatus ? `${STATUS_LABELS[c.fromStatus]} → ` : ""}
              {STATUS_LABELS[c.toStatus]}
            </p>
          )}
          {c.body && <p className="mt-1 whitespace-pre-wrap break-words">{c.body}</p>}
        </li>
      ))}
    </ol>
  );
}
