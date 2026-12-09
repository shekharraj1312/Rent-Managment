"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Building2, ChevronRight } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { switchOrganizationAction } from "./actions";

export function OrganizationList({ organizations }: { organizations: { id: string; name: string; roleLabel: string; suspended?: boolean }[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function choose(organizationId: string) {
    setError(null);
    startTransition(async () => {
      const res = await switchOrganizationAction({ organizationId });
      if (!res.ok) return setError(res.error);
      router.replace("/dashboard");
      router.refresh();
    });
  }

  return (
    <div className="grid gap-3">
      {error && <Alert variant="destructive">{error}</Alert>}
      <ul className="divide-y rounded-lg border bg-card">
        {organizations.map((o) => (
          <li key={o.id}>
            <button
              type="button"
              disabled={pending || o.suspended}
              onClick={() => choose(o.id)}
              className="hover:bg-accent flex w-full items-center gap-3 px-4 py-3 text-left disabled:opacity-60"
            >
              <Building2 className="text-primary size-5" aria-hidden />
              <span className="flex-1">
                <span className="block font-medium">{o.name}</span>
                <span className="text-muted-foreground block text-sm">
                  {o.suspended ? "Suspended. Contact RentEase support." : o.roleLabel}
                </span>
              </span>
              <ChevronRight className="text-muted-foreground size-4" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
