"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore } from "lucide-react";
import { Button } from "@/components/ui/button";
import { archiveRenterAction, restoreRenterAction } from "./actions";

export function ArchiveRenterButton({ renterId, archived }: { renterId: string; archived: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="grid gap-1">
      <Button
        variant="outline"
        disabled={pending}
        onClick={() => {
          if (!archived && !window.confirm("Archive this renter? Their tenancy and payment history is kept, and you can restore them later.")) return;
          setError(null);
          start(async () => {
            const res = archived ? await restoreRenterAction({ renterId }) : await archiveRenterAction({ renterId });
            if (!res.ok) return setError(res.error);
            router.refresh();
          });
        }}
      >
        {archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
        {pending ? "Saving…" : archived ? "Restore" : "Archive"}
      </Button>
      {error && (
        <p role="alert" className="text-destructive max-w-xs text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
