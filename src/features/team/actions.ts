"use server";

import { headers } from "next/headers";
import { db } from "@/server/db";
import { auth } from "@/server/auth/auth";
import { env } from "@/server/env";
import { runAction } from "@/server/actions";
import { requireOrgContext, requireSession } from "@/server/auth/session";
import { getRequestMeta } from "@/server/request-meta";
import { enforceRateLimit } from "@/server/rate-limit";
import { getEmailProvider } from "@/server/integrations/email";
import { logger } from "@/server/logger";
import type { OrgRole } from "@/server/permissions/roles";
import { ROLE_LABELS } from "@/server/permissions/roles";
import {
  acceptInvitation,
  changeMemberRole,
  createInvitation,
  regenerateInvitationLink,
  removeMember,
  revokeInvitation,
  setMemberStatus,
} from "./service";
import {
  acceptInvitationSchema,
  changeRoleSchema,
  createInvitationSchema,
  invitationIdSchema,
  memberIdSchema,
  memberStatusSchema,
} from "./validation";

function inviteUrl(token: string) {
  return `${env().BETTER_AUTH_URL}/invite/${token}`;
}

async function emailInvite(to: string, orgName: string, role: string, url: string) {
  try {
    await getEmailProvider().send({
      to,
      subject: `You're invited to ${orgName} on RentEase`,
      text: `You have been invited to join ${orgName} on RentEase as ${ROLE_LABELS[role as OrgRole] ?? role}.\n\nAccept the invitation (valid for 7 days):\n${url}\n\nIf you weren't expecting this, you can ignore this email.`,
    });
    return true;
  } catch {
    logger.warn("invitation_email_failed");
    return false;
  }
}

/** Returns the link ONCE (for copy / WhatsApp share). It cannot be shown again later. */
export async function createInvitationAction(raw: unknown) {
  return runAction(createInvitationSchema, raw, async (input) => {
    const ctx = await requireOrgContext("invitation:create");
    await enforceRateLimit(db, "invitation", ctx.organizationId);
    const { token } = await createInvitation(db, ctx, input, await getRequestMeta());
    const url = inviteUrl(token);
    const emailed = input.kind === "email" ? await emailInvite(input.email, ctx.organizationName, input.role, url) : false;
    return { url, emailed, channel: input.kind, organizationName: ctx.organizationName };
  });
}

export async function regenerateInvitationLinkAction(raw: unknown) {
  return runAction(invitationIdSchema, raw, async ({ invitationId }) => {
    const ctx = await requireOrgContext("invitation:create");
    await enforceRateLimit(db, "invitation", ctx.organizationId);
    const res = await regenerateInvitationLink(db, ctx, invitationId, await getRequestMeta());
    const url = inviteUrl(res.token);
    const emailed = res.email ? await emailInvite(res.email, ctx.organizationName, res.role, url) : false;
    return { url, emailed, channel: res.email ? ("email" as const) : ("phone" as const), organizationName: ctx.organizationName };
  });
}

export async function revokeInvitationAction(raw: unknown) {
  return runAction(invitationIdSchema, raw, async ({ invitationId }) => {
    const ctx = await requireOrgContext("invitation:cancel");
    await revokeInvitation(db, ctx, invitationId, await getRequestMeta());
    return null;
  });
}

export async function acceptInvitationAction(raw: unknown) {
  return runAction(acceptInvitationSchema, raw, async ({ token }) => {
    const session = await requireSession();
    const { organizationId } = await acceptInvitation(db, { userId: session.user.id, token, ...(await getRequestMeta()) });
    await auth.api.setActiveOrganization({ headers: await headers(), body: { organizationId } });
    return { organizationId };
  });
}

export async function changeMemberRoleAction(raw: unknown) {
  return runAction(changeRoleSchema, raw, async ({ memberId, role }) => {
    const ctx = await requireOrgContext("member:update");
    await changeMemberRole(db, ctx, memberId, role as OrgRole, await getRequestMeta());
    return null;
  });
}

export async function setMemberStatusAction(raw: unknown) {
  return runAction(memberStatusSchema, raw, async ({ memberId, status }) => {
    const ctx = await requireOrgContext("member:update");
    await setMemberStatus(db, ctx, memberId, status, await getRequestMeta());
    return null;
  });
}

export async function removeMemberAction(raw: unknown) {
  return runAction(memberIdSchema, raw, async ({ memberId }) => {
    const ctx = await requireOrgContext("member:delete");
    await removeMember(db, ctx, memberId, await getRequestMeta());
    return null;
  });
}
