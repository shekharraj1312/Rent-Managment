import { Lock, Inbox, Loader2 } from "lucide-react";

export function NoAccess({ what }: { what: string }) {
  return (
    <div role="status" className="bg-card flex flex-col items-center gap-2 rounded-xl border px-6 py-10 text-center">
      <Lock className="text-muted-foreground size-6" aria-hidden />
      <p className="font-medium">You don&apos;t have access to {what}</p>
      <p className="text-muted-foreground text-sm">Ask an owner or admin of this organization if you need it.</p>
    </div>
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="bg-card flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center">
      <Inbox className="text-muted-foreground size-6" aria-hidden />
      <p className="font-medium">{title}</p>
      {description && <p className="text-muted-foreground text-sm">{description}</p>}
      {action}
    </div>
  );
}

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="text-muted-foreground flex items-center gap-2 py-10">
      <Loader2 className="size-4 animate-spin" aria-hidden /> {label}
    </div>
  );
}
