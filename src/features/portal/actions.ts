"use server";

import { z } from "zod";
import { db } from "@/server/db";
import { runAction } from "@/server/actions";
import { requireOrgContext, requireRenterContext, requireSession } from "@/server/auth/session";
import { getRequestMeta } from "@/server/request-meta";
import { enforceRateLimit } from "@/server/rate-limit";
import { appUrl } from "@/features/notifications/service";
import { portalInviteMessage } from "@/features/notifications/templates";
import { claimPortalInvitation, createPortalInvitation, revokePortalAccess } from "./invitations";
import { updateMyContact } from "./service";
import { claimPortalSchema, portalContactSchema, renterIdSchema } from "./validation";

/**
 * Landlord: create a one-time portal link for a renter. The link is returned
 * once (only its hash is stored) for the landlord to share on WhatsApp or copy.
 */
export async function invitePortalAction(raw: unknown) {
  return runAction(renterIdSchema, raw, async ({ renterId }) => {
    const ctx = await requireOrgContext("renter:update");
    await enforceRateLimit(db, "invitation", ctx.organizationId);
    const inv = await createPortalInvitation(db, ctx, renterId, await getRequestMeta());
    const url = appUrl(`/claim/${inv.token}`);
    return {
      url,
      phoneNumber: inv.phoneNumber,
      message: portalInviteMessage({ organizationName: ctx.organizationName, renterName: inv.renterName.split(" ")[0]! }, url),
    };
  });
}

export async function revokePortalAction(raw: unknown) {
  return runAction(renterIdSchema, raw, async ({ renterId }) => {
    const ctx = await requireOrgContext("renter:update");
    await revokePortalAccess(db, ctx, renterId, await getRequestMeta());
    return null;
  });
}

/** Renter: accept a portal link with the signed-in (phone-verified) account. */
export async function claimPortalAction(raw: unknown) {
  return runAction(claimPortalSchema, raw, async ({ token }) => {
    const session = await requireSession();
    await enforceRateLimit(db, "portalClaim", session.user.id);
    await claimPortalInvitation(db, { userId: session.user.id, token, ...(await getRequestMeta()) });
    return null;
  });
}

export async function updateMyContactAction(raw: unknown) {
  return runAction(portalContactSchema, raw, async (input) => {
    const ctx = await requireRenterContext();
    await updateMyContact(db, ctx, input, await getRequestMeta());
    return null;
  });
}

export async function markMyNotificationsReadAction(raw: unknown) {
  return runAction(z.object({ ids: z.array(z.uuid()).max(100).optional() }), raw, async ({ ids }) => {
    const { markRenterRead } = await import("@/features/notifications/service");
    await markRenterRead(db, await requireRenterContext(), ids);
    return null;
  });
}
