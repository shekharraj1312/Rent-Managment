"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { formatIndianMobile } from "@/lib/phone";
import { setPropertyAssignmentsAction } from "./actions";

type Manager = { memberId: string; name: string; phoneNumber: string | null; email: string | null };

export function AssignmentsEditor({ propertyId, managers, assigned }: { propertyId: string; managers: Manager[]; assigned: string[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set(assigned));
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  if (managers.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        No property managers in your team yet.{" "}
        <Link href="/team" className="text-primary hover:underline">
          Invite one
        </Link>{" "}
        to give them access to only this property.
      </p>
    );
  }

  const dirty = selected.size !== assigned.length || assigned.some((a) => !selected.has(a));

  return (
    <div className="grid gap-3">
      {msg && <Alert variant={msg.ok ? "success" : "destructive"}>{msg.text}</Alert>}
      <ul className="grid gap-2">
        {managers.map((m) => (
          <li key={m.memberId}>
            <label className="flex items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-[var(--primary)]"
                checked={selected.has(m.memberId)}
                onChange={(e) => {
                  const next = new Set(selected);
                  if (e.target.checked) next.add(m.memberId);
                  else next.delete(m.memberId);
                  setSelected(next);
                  setMsg(null);
                }}
              />
              <span>
                <span className="font-medium">{m.name || "Unnamed"}</span>
                <span className="text-muted-foreground block">{m.phoneNumber ? formatIndianMobile(m.phoneNumber) : m.email}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <Button
        size="sm"
        className="w-fit"
        disabled={!dirty || pending}
        onClick={() =>
          start(async () => {
            const res = await setPropertyAssignmentsAction({ propertyId, memberIds: Array.from(selected) });
            setMsg(res.ok ? { ok: true, text: "Managers updated." } : { ok: false, text: res.error });
            if (res.ok) router.refresh();
          })
        }
      >
        {pending ? "Saving…" : "Save managers"}
      </Button>
    </div>
  );
}
