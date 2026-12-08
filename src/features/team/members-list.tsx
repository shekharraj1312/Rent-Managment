"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { NativeSelect } from "@/components/ui/native-select";
import { formatIndianMobile } from "@/lib/phone";
import { ROLE_LABELS, type OrgRole } from "@/lib/roles";
import { changeMemberRoleAction, removeMemberAction, setMemberStatusAction } from "./actions";

type Member = {
  memberId: string;
  name: string;
  email: string | null;
  phoneNumber: string | null;
  role: string;
  status: string | null;
  isSelf: boolean;
  assignedProperties: number;
  joinedLabel: string;
};

export function MembersList({ members, canManage, assignableRoles, actorRole }: { members: Member[]; canManage: boolean; assignableRoles: OrgRole[]; actorRole: OrgRole }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [roles, setRoles] = useState<Record<string, string>>({});

  function run(fn: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    start(async () => {
      const res = await fn();
      if (!res.ok) return setError(res.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  return (
    <div className="grid gap-3">
      {error && <Alert variant="destructive">{error}</Alert>}
      <ul className="divide-y">
        {members.map((m) => {
          const manageable = canManage && !m.isSelf && (m.role !== "owner" || actorRole === "owner");
          const selectedRole = roles[m.memberId] ?? m.role;
          return (
            <li key={m.memberId} className="grid gap-3 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {m.name || "Unnamed"} {m.isSelf && <span className="text-muted-foreground text-sm font-normal">(you)</span>}
                  <Badge variant="secondary">{ROLE_LABELS[m.role as OrgRole] ?? m.role}</Badge>
                  {m.status === "suspended" && <Badge variant="destructive">Suspended</Badge>}
                </p>
                <p className="text-muted-foreground text-sm">
                  {[m.phoneNumber && formatIndianMobile(m.phoneNumber), m.email].filter(Boolean).join(" · ") || "—"} · joined {m.joinedLabel}
                  {m.role === "property_manager" && ` · ${m.assignedProperties} ${m.assignedProperties === 1 ? "property" : "properties"} assigned`}
                </p>
              </div>
              {manageable && (
                <div className="flex flex-wrap items-center gap-2">
                  {m.status === "active" && (
                    <>
                      <label className="sr-only" htmlFor={`role-${m.memberId}`}>
                        Role for {m.name}
                      </label>
                      <NativeSelect
                        id={`role-${m.memberId}`}
                        value={selectedRole}
                        onChange={(e) => setRoles({ ...roles, [m.memberId]: e.target.value })}
                        className="h-8 w-44 text-sm"
                      >
                        {Array.from(new Set([...assignableRoles, m.role as OrgRole])).map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r]}
                          </option>
                        ))}
                      </NativeSelect>
                      {selectedRole !== m.role && (
                        <Button size="sm" disabled={pending} onClick={() => run(() => changeMemberRoleAction({ memberId: m.memberId, role: selectedRole }))}>
                          Save role
                        </Button>
                      )}
                    </>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => {
                      const suspend = m.status === "active";
                      if (suspend && !window.confirm(`Suspend ${m.name || "this member"}? They lose access until reactivated.`)) return;
                      run(() => setMemberStatusAction({ memberId: m.memberId, status: suspend ? "suspended" : "active" }));
                    }}
                  >
                    {m.status === "active" ? "Suspend" : "Reactivate"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive"
                    disabled={pending}
                    onClick={() => {
                      if (!window.confirm(`Remove ${m.name || "this member"} from the organization? Their past actions stay in the history.`)) return;
                      run(() => removeMemberAction({ memberId: m.memberId }));
                    }}
                  >
                    Remove
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
