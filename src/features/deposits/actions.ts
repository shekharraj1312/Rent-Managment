"use server";

import { db } from "@/server/db";
import { runAction } from "@/server/actions";
import { requireOrgContext } from "@/server/auth/session";
import { getRequestMeta } from "@/server/request-meta";
import { getMoveOutPreview, moveOut, recordDeposit } from "./service";
import { moveOutPreviewSchema, moveOutSchema, recordDepositSchema } from "./validation";

export async function recordDepositAction(raw: unknown) {
  return runAction(recordDepositSchema, raw, async (input) => {
    const ctx = await requireOrgContext("deposit:record");
    return recordDeposit(db, ctx, input, await getRequestMeta());
  });
}

/** Read-only: what a move-out on this date would do. Amounts go to the client as strings. */
export async function moveOutPreviewAction(raw: unknown) {
  return runAction(moveOutPreviewSchema, raw, async (input) => {
    const ctx = await requireOrgContext("tenancy:move_out");
    const p = await getMoveOutPreview(db, ctx, input);
    return {
      voided: p.voided,
      finalInvoices: p.finalInvoices.map((i) => ({ number: i.number, periodStart: i.periodStart, totalPaise: i.totalPaise.toString() })),
      open: p.open.map((i) => ({ number: i.number, dueDate: i.dueDate, balancePaise: i.balancePaise.toString() })),
      duePaise: p.duePaise.toString(),
      creditPaise: p.creditPaise.toString(),
      depositHeldPaise: p.depositHeldPaise.toString(),
    };
  });
}

export async function moveOutAction(raw: unknown) {
  return runAction(moveOutSchema, raw, async (input) => {
    const ctx = await requireOrgContext("tenancy:move_out");
    const r = await moveOut(db, ctx, input, await getRequestMeta());
    return { refundPaise: r.refundPaise.toString(), remainingDuePaise: r.remainingDuePaise.toString() };
  });
}
