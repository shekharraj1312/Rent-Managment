"use server";

import { db } from "@/server/db";
import { runAction } from "@/server/actions";
import { requireOrgContext } from "@/server/auth/session";
import { getRequestMeta } from "@/server/request-meta";
import { recordPayment, reversePayment } from "./service";
import { recordPaymentSchema, reversePaymentSchema } from "./validation";

export async function recordPaymentAction(raw: unknown) {
  return runAction(recordPaymentSchema, raw, async (input) => {
    const ctx = await requireOrgContext("payment:record");
    return recordPayment(db, ctx, input, await getRequestMeta());
  });
}

export async function reversePaymentAction(raw: unknown) {
  return runAction(reversePaymentSchema, raw, async (input) => {
    const ctx = await requireOrgContext("payment:reverse");
    await reversePayment(db, ctx, input, await getRequestMeta());
  });
}
