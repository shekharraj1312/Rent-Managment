"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { switchOrganizationAction } from "@/features/organizations/actions";

export function OrgSwitcher({ current, organizations }: { current: string; organizations: { id: string; name: string }[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const currentName = organizations.find((o) => o.id === current)?.name ?? "";

  if (organizations.length < 2) {
    return <span className="max-w-[12rem] truncate font-medium sm:max-w-xs">{currentName}</span>;
  }
  return (
    <label className="flex items-center gap-2">
      <span className="sr-only">Switch organization</span>
      <select
        value={current}
        disabled={pending}
        onChange={(e) =>
          startTransition(async () => {
            const res = await switchOrganizationAction({ organizationId: e.target.value });
            if (res.ok) router.refresh();
          })
        }
        className="bg-card max-w-[12rem] truncate rounded-md border px-2 py-1.5 text-sm font-medium sm:max-w-xs"
      >
        {organizations.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
}
