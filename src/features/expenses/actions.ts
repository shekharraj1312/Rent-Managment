"use server";

import { db } from "@/server/db";
import { runAction } from "@/server/actions";
import { requireOrgContext } from "@/server/auth/session";
import { getRequestMeta } from "@/server/request-meta";
import { createExpense, voidExpense } from "./service";
import { createExpenseSchema, voidExpenseSchema } from "./validation";

export async function createExpenseAction(raw: unknown) {
  return runAction(createExpenseSchema, raw, async (input) => {
    const ctx = await requireOrgContext("expense:create");
    return createExpense(db, ctx, input, await getRequestMeta());
  });
}

export async function voidExpenseAction(raw: unknown) {
  return runAction(voidExpenseSchema, raw, async (input) => {
    const ctx = await requireOrgContext("expense:update");
    await voidExpense(db, ctx, input, await getRequestMeta());
    return null;
  });
}
