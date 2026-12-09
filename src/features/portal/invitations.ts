import "server-only";
import { orgTx } from "@/server/db/org-tx";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { organization, portalInvitations, renterUserLinks, renters, tenancies, tenancyRenters, user } from "@/db/schema";
import type { Database, DbOrTx } from "@/server/db";
import type { OrgContext } from "@/server/permissions/context";
import { requirePermission } from "@/server/permissions/context";
import { AccessDeniedError } from "@/server/permissions/errors";
import { writeAudit } from "@/server/audit/audit";
import { DomainError } from "@/server/actions";
import { getAccessibleRenter } from "@/features/renters/service";
import { maskMobile } from "@/lib/phone";

export const PORTAL_INVITATION_TTL_DAYS = 7;
type Meta = { ipAddress?: string | null; userAgent?: string | null };

export function hashPortalToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/** Portal status of one renter, for the landlord's renter and tenancy pages. */
export async function getPortalStatus(dbx: DbOrTx, ctx: OrgContext, renterId: string) {
  await getAccessibleRenter(dbx, ctx, renterId);
  const [[link], [pending]] = await Promise.all([
    dbx
      .select({ id: renterUserLinks.id, createdAt: renterUserLinks.createdAt })
      .from(renterUserLinks)
      .where(and(eq(renterUserLinks.organizationId, ctx.organizationId), eq(renterUserLinks.renterId, renterId), isNull(renterUserLinks.revokedAt)))
      .limit(1),
    dbx
      .select({ id: portalInvitations.id, expiresAt: portalInvitations.expiresAt })
      .from(portalInvitations)
      .where(and(eq(portalInvitations.organizationId, ctx.organizationId), eq(portalInvitations.renterId, renterId), eq(portalInvitations.status, "pending")))
      .limit(1),
  ]);
  return {
    linkedSince: link?.createdAt ?? null,
    pendingUntil: pending && pending.expiresAt.getTime() > Date.now() ? pending.expiresAt : null,
  };
}

/**
 * Creates (or replaces) the renter's one-time portal invitation. The old link
 * stops working. Returns the raw token once, for sharing.
 */
export async function createPortalInvitation(dbx: Database, ctx: OrgContext, renterId: string, meta: Meta = {}) {
  requirePermission(ctx, "renter:update");
  return orgTx(dbx, ctx, async (tx) => {
    const r = await getAccessibleRenter(tx, ctx, renterId);
    if (r.status !== "active") throw new DomainError("Restore this renter before inviting them to the portal.");
    const [onTenancy] = await tx
      .select({ id: tenancies.id })
      .from(tenancyRenters)
      .innerJoin(tenancies, and(eq(tenancies.id, tenancyRenters.tenancyId), eq(tenancies.organizationId, tenancyRenters.organizationId)))
      .where(
        and(
          eq(tenancyRenters.organizationId, ctx.organizationId),
          eq(tenancyRenters.renterId, renterId),
          sql`${tenancies.status} in ('scheduled','active','notice_given','moved_out','expired')`,
        ),
      )
      .limit(1);
    if (!onTenancy) throw new DomainError("Activate a tenancy for this renter first. The portal shows their tenancy, rent and receipts.");
    const [linked] = await tx
      .select({ id: renterUserLinks.id })
      .from(renterUserLinks)
      .where(and(eq(renterUserLinks.renterId, renterId), isNull(renterUserLinks.revokedAt)))
      .limit(1);
    if (linked) throw new DomainError("This renter already uses the portal.");

    await tx
      .update(portalInvitations)
      .set({ status: "revoked", revokedAt: new Date() })
      .where(and(eq(portalInvitations.organizationId, ctx.organizationId), eq(portalInvitations.renterId, renterId), eq(portalInvitations.status, "pending")));
    const token = randomBytes(32).toString("base64url");
    const [inv] = await tx
      .insert(portalInvitations)
      .values({
        organizationId: ctx.organizationId,
        renterId,
        tokenHash: hashPortalToken(token),
        expiresAt: new Date(Date.now() + PORTAL_INVITATION_TTL_DAYS * 86_400_000),
        invitedByUserId: ctx.userId,
      })
      .returning({ id: portalInvitations.id });
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "portal_invitation.created",
      entityType: "renter",
      entityId: renterId,
      metadata: { invitationId: inv!.id, phone: maskMobile(r.phoneNumber) },
      ...meta,
    });
    return { token, invitationId: inv!.id, renterName: r.fullName, phoneNumber: r.phoneNumber, email: r.email };
  });
}

/** Ends a renter's portal access (and any pending invitation). History stays. */
export async function revokePortalAccess(dbx: Database, ctx: OrgContext, renterId: string, meta: Meta = {}) {
  requirePermission(ctx, "renter:update");
  await orgTx(dbx, ctx, async (tx) => {
    await getAccessibleRenter(tx, ctx, renterId);
    const now = new Date();
    const links = await tx
      .update(renterUserLinks)
      .set({ revokedAt: now, revokedByUserId: ctx.userId })
      .where(and(eq(renterUserLinks.organizationId, ctx.organizationId), eq(renterUserLinks.renterId, renterId), isNull(renterUserLinks.revokedAt)))
      .returning({ id: renterUserLinks.id });
    const invites = await tx
      .update(portalInvitations)
      .set({ status: "revoked", revokedAt: now })
      .where(and(eq(portalInvitations.organizationId, ctx.organizationId), eq(portalInvitations.renterId, renterId), eq(portalInvitations.status, "pending")))
      .returning({ id: portalInvitations.id });
    if (!links.length && !invites.length) throw new DomainError("This renter has no portal access to remove.");
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "portal_access.revoked",
      entityType: "renter",
      entityId: renterId,
      metadata: { links: links.length, invitations: invites.length },
      ...meta,
    });
  });
}

export type PortalInvitationPreview = {
  organizationName: string;
  renterFirstName: string;
  maskedPhone: string;
  state: "valid" | "expired" | "accepted" | "revoked";
};

/** Public preview for the claim page: organization, first name and a masked mobile only. */
export async function getPortalInvitationPreview(dbx: DbOrTx, token: string): Promise<PortalInvitationPreview | null> {
  const [row] = await dbx
    .select({ inv: portalInvitations, orgName: organization.name, renterName: renters.fullName, phone: renters.phoneNumber })
    .from(portalInvitations)
    .innerJoin(organization, eq(organization.id, portalInvitations.organizationId))
    .innerJoin(renters, and(eq(renters.id, portalInvitations.renterId), eq(renters.organizationId, portalInvitations.organizationId)))
    .where(eq(portalInvitations.tokenHash, hashPortalToken(token)))
    .limit(1);
  if (!row) return null;
  const { inv } = row;
  const state = inv.status === "accepted" ? "accepted" : inv.status === "revoked" ? "revoked" : inv.expiresAt.getTime() <= Date.now() ? "expired" : "valid";
  return { organizationName: row.orgName, renterFirstName: row.renterName.split(/\s+/)[0] ?? "", maskedPhone: maskMobile(row.phone), state };
}

/**
 * Links the signed-in user to the invited renter record. Only when the token
 * is valid and unused AND the user's VERIFIED mobile equals the renter's
 * mobile, so a forwarded link is useless to anyone else.
 */
export async function claimPortalInvitation(dbx: Database, args: { userId: string; token: string } & Meta) {
  return dbx.transaction(async (tx) => {
    const [inv] = await tx
      .select()
      .from(portalInvitations)
      .where(eq(portalInvitations.tokenHash, hashPortalToken(args.token)))
      .for("update");
    if (!inv) throw new DomainError("This portal link is not valid.", "INVITE_INVALID");
    if (inv.status === "accepted") throw new DomainError("This portal link has already been used. Sign in to see your rentals.", "INVITE_USED");
    if (inv.status === "revoked") throw new DomainError("This portal link was replaced or cancelled. Ask your landlord for a new one.", "INVITE_REVOKED");
    if (inv.expiresAt.getTime() <= Date.now()) throw new DomainError("This portal link has expired. Ask your landlord for a new one.", "INVITE_EXPIRED");

    const [[u], [r]] = await Promise.all([
      tx.select().from(user).where(eq(user.id, args.userId)).limit(1),
      tx
        .select()
        .from(renters)
        .where(and(eq(renters.organizationId, inv.organizationId), eq(renters.id, inv.renterId)))
        .for("update"),
    ]);
    if (!u || !r) throw new AccessDeniedError("claim_failed");
    if (!u.phoneNumberVerified || u.phoneNumber !== r.phoneNumber) {
      throw new DomainError(`This link is for ${maskMobile(r.phoneNumber)}. Sign in with that mobile number to open it.`, "INVITE_WRONG_ACCOUNT");
    }
    const [existing] = await tx
      .select({ userId: renterUserLinks.userId })
      .from(renterUserLinks)
      .where(and(eq(renterUserLinks.renterId, r.id), isNull(renterUserLinks.revokedAt)))
      .limit(1);
    if (existing && existing.userId !== u.id) throw new DomainError("This renter record is already linked to another login.", "ALREADY_LINKED");
    if (!existing) {
      await tx.insert(renterUserLinks).values({ organizationId: inv.organizationId, renterId: r.id, userId: u.id, invitationId: inv.id });
    }
    await tx.update(portalInvitations).set({ status: "accepted", acceptedAt: new Date(), acceptedByUserId: u.id }).where(eq(portalInvitations.id, inv.id));
    // Mobile sign-up leaves the name blank; use the name the landlord knows them by.
    if (!u.name.trim()) await tx.update(user).set({ name: r.fullName }).where(eq(user.id, u.id));
    await writeAudit(tx, {
      organizationId: inv.organizationId,
      actor: { type: "user", userId: u.id },
      action: "portal_invitation.claimed",
      entityType: "renter",
      entityId: r.id,
      metadata: { invitationId: inv.id },
      ipAddress: args.ipAddress,
      userAgent: args.userAgent,
    });
    return { organizationId: inv.organizationId, renterId: r.id };
  });
}
