"use server";

import { z } from "zod";
import { db } from "@/server/db";
import { runAction } from "@/server/actions";
import { requireOrgContext } from "@/server/auth/session";
import { getRequestMeta } from "@/server/request-meta";
import { enforceRateLimit } from "@/server/rate-limit";
import { markStaffRead, retryFailedEmails, sendManualReminder } from "./service";

export async function sendReminderAction(raw: unknown) {
  return runAction(z.object({ invoiceId: z.uuid() }), raw, async ({ invoiceId }) => {
    const ctx = await requireOrgContext("notification:send");
    await enforceRateLimit(db, "manualReminder", ctx.organizationId);
    return sendManualReminder(db, ctx, invoiceId, await getRequestMeta());
  });
}

export async function markNotificationsReadAction(raw: unknown) {
  return runAction(z.object({ ids: z.array(z.uuid()).max(100).optional() }), raw, async ({ ids }) => {
    await markStaffRead(db, await requireOrgContext(), ids);
    return null;
  });
}

export async function retryFailedEmailsAction(raw: unknown) {
  return runAction(z.object({}), raw, async () => {
    const ctx = await requireOrgContext("notification:send");
    return retryFailedEmails(db, ctx);
  });
}
