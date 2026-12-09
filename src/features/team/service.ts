import "server-only";
import { orgTx } from "@/server/db/org-tx";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, sql } from "drizzle-orm";
import { member, memberInvitations, organization, propertyAssignments, user } from "@/db/schema";
import type { Database, DbOrTx } from "@/server/db";
import type { OrgContext } from "@/server/permissions/context";
import { requirePermission } from "@/server/permissions/context";
import { AccessDeniedError } from "@/server/permissions/errors";
import { isOrgRole, ROLE_LABELS, type OrgRole } from "@/server/permissions/roles";
import { writeAudit } from "@/server/audit/audit";
import { DomainError } from "@/server/actions";
import { isUniqueViolation } from "@/server/db/errors";
import { isPlaceholderEmail } from "@/server/auth/placeholder";
import { maskMobile } from "@/lib/phone";
import { canAssignRole, checkMemberAction, type MemberAction } from "./rules";
import type { CreateInvitationData } from "./validation";

export const INVITATION_TTL_DAYS = 7;
export const MAX_PENDING_INVITATIONS = 50;
type Meta = { ipAddress?: string | null; userAgent?: string | null };

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function newToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashInviteToken(token) };
}

function expiry(now = new Date()) {
  return new Date(now.getTime() + INVITATION_TTL_DAYS * 86_400_000);
}

function maskEmail(email: string) {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 2)}${"•".repeat(Math.max(1, local.length - 2))}@${domain}`;
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

export async function listMembers(dbx: DbOrTx, ctx: OrgContext) {
  requirePermission(ctx, "property:read"); // any staff role may see who is on the team
  const assignmentCounts = dbx
    .select({ memberId: propertyAssignments.memberId, n: count().as("n") })
    .from(propertyAssignments)
    .where(eq(propertyAssignments.organizationId, ctx.organizationId))
    .groupBy(propertyAssignments.memberId)
    .as("ac");
  const rows = await dbx
    .select({
      memberId: member.id,
      userId: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      phoneNumber: user.phoneNumber,
      role: member.role,
      status: member.status,
      joinedAt: member.createdAt,
      assignedProperties: sql<number>`coalesce(${assignmentCounts.n}, 0)::int`,
    })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .leftJoin(assignmentCounts, eq(assignmentCounts.memberId, member.id))
    .where(and(eq(member.organizationId, ctx.organizationId), sql`${member.status} <> 'removed'`))
    .orderBy(sql`case ${member.role} when 'owner' then 0 when 'admin' then 1 when 'property_manager' then 2 else 3 end`, asc(user.name));
  return rows.map((r) => ({
    ...r,
    email: isPlaceholderEmail(r.email) ? null : r.email,
    isSelf: r.memberId === ctx.memberId,
  }));
}

async function loadTargetForUpdate(tx: DbOrTx, ctx: OrgContext, memberId: string) {
  const [target] = await tx
    .select({ memberId: member.id, role: member.role, status: member.status, userId: member.userId })
    .from(member)
    .where(and(eq(member.organizationId, ctx.organizationId), eq(member.id, memberId)))
    .for("update");
  if (!target || !isOrgRole(target.role)) throw new AccessDeniedError("member_not_found");
  // Lock owner rows so two admins can't remove the last two owners concurrently.
  const owners = await tx
    .select({ id: member.id })
    .from(member)
    .where(and(eq(member.organizationId, ctx.organizationId), eq(member.role, "owner"), eq(member.status, "active")))
    .for("update");
  return { target: { ...target, role: target.role as OrgRole, status: target.status ?? "active" }, activeOwnerCount: owners.length };
}

async function manageMember(
  dbx: Database,
  ctx: OrgContext,
  memberId: string,
  action: MemberAction,
  apply: (tx: DbOrTx, target: { role: OrgRole; status: string }) => Promise<Record<string, unknown>>,
  newRole?: OrgRole,
  meta: Meta = {},
) {
  requirePermission(ctx, action === "remove" ? "member:delete" : "member:update");
  await orgTx(dbx, ctx, async (tx) => {
    const { target, activeOwnerCount } = await loadTargetForUpdate(tx, ctx, memberId);
    const problem = checkMemberAction({ actor: { memberId: ctx.memberId, role: ctx.role }, target, action, newRole, activeOwnerCount });
    if (problem) throw new DomainError(problem, "MEMBER_RULE");
    const metadata = await apply(tx, target);
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: `member.${action}`,
      entityType: "member",
      entityId: memberId,
      metadata,
      ...meta,
    });
  });
}

export async function changeMemberRole(dbx: Database, ctx: OrgContext, memberId: string, role: OrgRole, meta?: Meta) {
  await manageMember(
    dbx,
    ctx,
    memberId,
    "change_role",
    async (tx, target) => {
      await tx.update(member).set({ role }).where(and(eq(member.organizationId, ctx.organizationId), eq(member.id, memberId)));
      if (target.role === "property_manager" && role !== "property_manager") {
        await tx.delete(propertyAssignments).where(and(eq(propertyAssignments.organizationId, ctx.organizationId), eq(propertyAssignments.memberId, memberId)));
      }
      return { from: target.role, to: role };
    },
    role,
    meta,
  );
}

export async function setMemberStatus(dbx: Database, ctx: OrgContext, memberId: string, status: "active" | "suspended", meta?: Meta) {
  await manageMember(
    dbx,
    ctx,
    memberId,
    status === "suspended" ? "suspend" : "reactivate",
    async (tx, target) => {
      await tx.update(member).set({ status }).where(and(eq(member.organizationId, ctx.organizationId), eq(member.id, memberId)));
      return { from: target.status, to: status };
    },
    undefined,
    meta,
  );
}

/** Soft removal: membership row stays (history), access ends, assignments are cleared. */
export async function removeMember(dbx: Database, ctx: OrgContext, memberId: string, meta?: Meta) {
  await manageMember(
    dbx,
    ctx,
    memberId,
    "remove",
    async (tx, target) => {
      await tx.update(member).set({ status: "removed" }).where(and(eq(member.organizationId, ctx.organizationId), eq(member.id, memberId)));
      await tx.delete(propertyAssignments).where(and(eq(propertyAssignments.organizationId, ctx.organizationId), eq(propertyAssignments.memberId, memberId)));
      return { role: target.role, previousStatus: target.status };
    },
    undefined,
    meta,
  );
}

// ---------------------------------------------------------------------------
// Invitations
// ---------------------------------------------------------------------------

export async function listPendingInvitations(dbx: DbOrTx, ctx: OrgContext) {
  requirePermission(ctx, "invitation:create");
  const rows = await dbx
    .select({
      id: memberInvitations.id,
      email: memberInvitations.email,
      phoneNumber: memberInvitations.phoneNumber,
      role: memberInvitations.role,
      expiresAt: memberInvitations.expiresAt,
      createdAt: memberInvitations.createdAt,
      invitedBy: user.name,
    })
    .from(memberInvitations)
    .innerJoin(user, eq(user.id, memberInvitations.invitedByUserId))
    .where(and(eq(memberInvitations.organizationId, ctx.organizationId), eq(memberInvitations.status, "pending")))
    .orderBy(desc(memberInvitations.createdAt));
  const now = Date.now();
  return rows.map((r) => ({ ...r, expired: r.expiresAt.getTime() <= now }));
}

/** Returns the raw token ONCE so the inviter can share the link. Only its hash is stored. */
export async function createInvitation(dbx: Database, ctx: OrgContext, input: CreateInvitationData, meta: Meta = {}) {
  requirePermission(ctx, "invitation:create");
  const role = input.role as OrgRole;
  if (!canAssignRole(ctx.role, role)) throw new DomainError("Only an owner can invite another owner.");
  try {
    return await orgTx(dbx, ctx, async (tx) => {
      // Already a member?
      const contactMatch =
        input.kind === "email" ? sql`lower(${user.email}) = ${input.email}` : eq(user.phoneNumber, input.phoneNumber);
      const [existing] = await tx
        .select({ status: member.status })
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(and(eq(member.organizationId, ctx.organizationId), contactMatch))
        .limit(1);
      if (existing && existing.status === "active") throw new DomainError("This person is already a member of your organization.");
      if (existing && existing.status === "suspended") throw new DomainError("This person is suspended. Reactivate them from the team list instead.");

      const [{ pending } = { pending: 0 }] = await tx
        .select({ pending: count() })
        .from(memberInvitations)
        .where(and(eq(memberInvitations.organizationId, ctx.organizationId), eq(memberInvitations.status, "pending")));
      if (pending >= MAX_PENDING_INVITATIONS) throw new DomainError("Too many pending invitations. Revoke some before inviting more.");

      const { token, tokenHash } = newToken();
      const [inv] = await tx
        .insert(memberInvitations)
        .values({
          organizationId: ctx.organizationId,
          email: input.kind === "email" ? input.email : null,
          phoneNumber: input.kind === "phone" ? input.phoneNumber : null,
          role,
          tokenHash,
          expiresAt: expiry(),
          invitedByUserId: ctx.userId,
        })
        .returning({ id: memberInvitations.id });
      await writeAudit(tx, {
        organizationId: ctx.organizationId,
        actor: { type: "user", userId: ctx.userId },
        action: "invitation.created",
        entityType: "invitation",
        entityId: inv!.id,
        metadata: { role, channel: input.kind, contact: input.kind === "email" ? maskEmail(input.email) : maskMobile(input.phoneNumber) },
        ...meta,
      });
      return { invitationId: inv!.id, token };
    });
  } catch (err) {
    if (isUniqueViolation(err, "member_invitations_pending_email_uidx") || isUniqueViolation(err, "member_invitations_pending_phone_uidx")) {
      throw new DomainError("An invitation is already pending for this person. Use “New link” on it instead.");
    }
    throw err;
  }
}

/** Issues a fresh link (old link stops working) and extends the expiry. */
export async function regenerateInvitationLink(dbx: Database, ctx: OrgContext, invitationId: string, meta: Meta = {}) {
  requirePermission(ctx, "invitation:create");
  return orgTx(dbx, ctx, async (tx) => {
    const [inv] = await tx
      .select()
      .from(memberInvitations)
      .where(and(eq(memberInvitations.organizationId, ctx.organizationId), eq(memberInvitations.id, invitationId), eq(memberInvitations.status, "pending")))
      .for("update");
    if (!inv) throw new AccessDeniedError("invitation_not_found");
    if (!canAssignRole(ctx.role, inv.role as OrgRole)) throw new DomainError("Only an owner can manage owner invitations.");
    const { token, tokenHash } = newToken();
    await tx.update(memberInvitations).set({ tokenHash, expiresAt: expiry() }).where(eq(memberInvitations.id, invitationId));
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "invitation.link_regenerated",
      entityType: "invitation",
      entityId: invitationId,
      ...meta,
    });
    return { token, email: inv.email, phoneNumber: inv.phoneNumber, role: inv.role };
  });
}

export async function revokeInvitation(dbx: Database, ctx: OrgContext, invitationId: string, meta: Meta = {}) {
  requirePermission(ctx, "invitation:cancel");
  await orgTx(dbx, ctx, async (tx) => {
    const res = await tx
      .update(memberInvitations)
      .set({ status: "revoked", revokedAt: new Date() })
      .where(and(eq(memberInvitations.organizationId, ctx.organizationId), eq(memberInvitations.id, invitationId), eq(memberInvitations.status, "pending")))
      .returning({ id: memberInvitations.id });
    if (!res.length) throw new AccessDeniedError("invitation_not_found");
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "invitation.revoked",
      entityType: "invitation",
      entityId: invitationId,
      ...meta,
    });
  });
}

export type InvitationPreview = {
  organizationName: string;
  roleLabel: string;
  channel: "email" | "phone";
  maskedContact: string;
  state: "valid" | "expired" | "accepted" | "revoked";
};

/** Public preview for the invite page. Reveals nothing beyond org name, role and a masked contact. */
export async function getInvitationPreview(dbx: DbOrTx, token: string): Promise<InvitationPreview | null> {
  const [row] = await dbx
    .select({ inv: memberInvitations, orgName: organization.name })
    .from(memberInvitations)
    .innerJoin(organization, eq(organization.id, memberInvitations.organizationId))
    .where(eq(memberInvitations.tokenHash, hashInviteToken(token)))
    .limit(1);
  if (!row) return null;
  const { inv } = row;
  const state =
    inv.status === "accepted" ? "accepted" : inv.status === "revoked" ? "revoked" : inv.expiresAt.getTime() <= Date.now() ? "expired" : "valid";
  return {
    organizationName: row.orgName,
    roleLabel: isOrgRole(inv.role) ? ROLE_LABELS[inv.role] : inv.role,
    channel: inv.email ? "email" : "phone",
    maskedContact: inv.email ? maskEmail(inv.email) : maskMobile(inv.phoneNumber!),
    state,
  };
}

/**
 * Accepts an invitation for the signed-in user. The user's VERIFIED email or
 * phone must match the invitation's contact, so a forwarded link is useless
 * to anyone else.
 */
export async function acceptInvitation(dbx: Database, args: { userId: string; token: string } & Meta) {
  return dbx.transaction(async (tx) => {
    const [inv] = await tx
      .select()
      .from(memberInvitations)
      .where(eq(memberInvitations.tokenHash, hashInviteToken(args.token)))
      .for("update");
    if (!inv) throw new DomainError("This invitation link is not valid.", "INVITE_INVALID");
    if (inv.status === "accepted") throw new DomainError("This invitation has already been used.", "INVITE_USED");
    if (inv.status === "revoked") throw new DomainError("This invitation was cancelled. Ask for a new one.", "INVITE_REVOKED");
    if (inv.expiresAt.getTime() <= Date.now()) throw new DomainError("This invitation has expired. Ask for a new link.", "INVITE_EXPIRED");

    const [u] = await tx.select().from(user).where(eq(user.id, args.userId)).limit(1);
    if (!u) throw new DomainError("Please sign in again.", "INVITE_INVALID");
    const matches = inv.email
      ? u.emailVerified && u.email.toLowerCase() === inv.email.toLowerCase()
      : !!u.phoneNumberVerified && u.phoneNumber === inv.phoneNumber;
    if (!matches) {
      throw new DomainError(
        inv.email
          ? `This invitation is for ${maskEmail(inv.email)}. Sign in with that email to accept it.`
          : `This invitation is for ${maskMobile(inv.phoneNumber!)}. Sign in with that mobile number to accept it.`,
        "INVITE_WRONG_ACCOUNT",
      );
    }

    const [existing] = await tx
      .select({ id: member.id, status: member.status })
      .from(member)
      .where(and(eq(member.organizationId, inv.organizationId), eq(member.userId, u.id)))
      .for("update");
    if (existing?.status === "active") throw new DomainError("You are already a member of this organization.", "ALREADY_MEMBER");
    if (existing?.status === "suspended") throw new DomainError("Your access to this organization is suspended. Contact its owner.", "SUSPENDED");

    let memberId: string;
    if (existing) {
      await tx.update(member).set({ status: "active", role: inv.role }).where(eq(member.id, existing.id));
      memberId = existing.id;
    } else {
      const [m] = await tx
        .insert(member)
        .values({ organizationId: inv.organizationId, userId: u.id, role: inv.role, status: "active", createdAt: new Date() })
        .returning({ id: member.id });
      memberId = m!.id;
    }
    await tx
      .update(memberInvitations)
      .set({ status: "accepted", acceptedAt: new Date(), acceptedByUserId: u.id })
      .where(eq(memberInvitations.id, inv.id));
    await writeAudit(tx, {
      organizationId: inv.organizationId,
      actor: { type: "user", userId: u.id },
      action: "invitation.accepted",
      entityType: "member",
      entityId: memberId,
      metadata: { invitationId: inv.id, role: inv.role, rejoined: !!existing },
      ipAddress: args.ipAddress,
      userAgent: args.userAgent,
    });
    return { organizationId: inv.organizationId };
  });
}
