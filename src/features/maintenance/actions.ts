"use server";

import { db } from "@/server/db";
import { runAction } from "@/server/actions";
import { requireOrgContext, requireRenterContext } from "@/server/auth/session";
import { getRequestMeta } from "@/server/request-meta";
import { enforceRateLimit } from "@/server/rate-limit";
import { addStaffComment, commentOnMyTicket, createTicket, raiseTicket, updateTicket } from "./service";
import { commentSchema, createTicketSchema, raiseTicketSchema, updateTicketSchema } from "./validation";

export async function createTicketAction(raw: unknown) {
  return runAction(createTicketSchema, raw, async (input) => {
    const ctx = await requireOrgContext("maintenance:create");
    return createTicket(db, ctx, input, await getRequestMeta());
  });
}

export async function updateTicketAction(raw: unknown) {
  return runAction(updateTicketSchema, raw, async (input) => {
    const ctx = await requireOrgContext("maintenance:update");
    await updateTicket(db, ctx, input, await getRequestMeta());
    return null;
  });
}

export async function addStaffCommentAction(raw: unknown) {
  return runAction(commentSchema, raw, async (input) => {
    const ctx = await requireOrgContext("maintenance:update");
    await addStaffComment(db, ctx, input, await getRequestMeta());
    return null;
  });
}

/** Renter portal. */
export async function raiseTicketAction(raw: unknown) {
  return runAction(raiseTicketSchema, raw, async (input) => {
    const ctx = await requireRenterContext();
    await enforceRateLimit(db, "renterTicket", ctx.userId);
    return raiseTicket(db, ctx, input, await getRequestMeta());
  });
}

export async function commentOnMyTicketAction(raw: unknown) {
  return runAction(commentSchema.omit({ internal: true }), raw, async (input) => {
    const ctx = await requireRenterContext();
    await enforceRateLimit(db, "renterComment", ctx.userId);
    await commentOnMyTicket(db, ctx, input, await getRequestMeta());
    return null;
  });
}
