"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore } from "lucide-react";
import { Button } from "@/components/ui/button";
import { archivePropertyAction, restorePropertyAction } from "./actions";

export function ArchivePropertyButton({ propertyId, archived }: { propertyId: string; archived: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="grid gap-1">
      <Button
        variant="outline"
        disabled={pending}
        onClick={() => {
          const ok = archived
            ? true
            : window.confirm("Archive this property? It will be hidden from lists. Its history is kept and you can restore it later.");
          if (!ok) return;
          setError(null);
          start(async () => {
            const res = archived ? await restorePropertyAction({ propertyId }) : await archivePropertyAction({ propertyId });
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
