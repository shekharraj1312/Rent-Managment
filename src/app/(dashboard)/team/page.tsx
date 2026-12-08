import { Suspense } from "react";
import type { Metadata } from "next";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { ORG_ROLES } from "@/server/permissions/roles";
import { db } from "@/server/db";
import { listMembers, listPendingInvitations } from "@/features/team/service";
import { canAssignRole } from "@/features/team/rules";
import { InviteForm } from "@/features/team/invite-form";
import { PendingInvitations } from "@/features/team/pending-invitations";
import { MembersList } from "@/features/team/members-list";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState } from "@/components/feedback/states";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateIN } from "@/lib/dates";

export const metadata: Metadata = { title: "Team" };

export default function TeamPage() {
  return (
    <div className="grid max-w-4xl gap-6">
      <PageHeader title="Team" description="People who can work in this organization and what they can do." />
      <Suspense fallback={<LoadingState />}>
        <Team />
      </Suspense>
    </div>
  );
}

async function Team() {
  const ctx = await requirePageOrgContext();
  const canInvite = can(ctx, "invitation:create");
  const canManage = can(ctx, "member:update");
  const [members, invitations] = await Promise.all([listMembers(db, ctx), canInvite ? listPendingInvitations(db, ctx) : Promise.resolve([])]);
  const assignableRoles = ORG_ROLES.filter((r) => canAssignRole(ctx.role, r));

  return (
    <>
      {canInvite && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Invite someone</CardTitle>
            <CardDescription>They&apos;ll sign in with that mobile number (WhatsApp code) or email, then accept.</CardDescription>
          </CardHeader>
          <CardContent>
            <InviteForm assignableRoles={assignableRoles} />
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle as="h2">Members ({members.length})</CardTitle>
          {canManage && <CardDescription>Assign properties to property managers from each property&apos;s page.</CardDescription>}
        </CardHeader>
        <CardContent>
          <MembersList
            canManage={canManage}
            actorRole={ctx.role}
            assignableRoles={assignableRoles}
            members={members.map((m) => ({ ...m, joinedLabel: formatDateIN(m.joinedAt) }))}
          />
        </CardContent>
      </Card>
      {canInvite && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Pending invitations</CardTitle>
          </CardHeader>
          <CardContent>
            <PendingInvitations invitations={invitations.map((i) => ({ ...i, expiresLabel: formatDateIN(i.expiresAt) }))} />
          </CardContent>
        </Card>
      )}
    </>
  );
}
