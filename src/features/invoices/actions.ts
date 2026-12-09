"use server";

import { db } from "@/server/db";
import { runAction } from "@/server/actions";
import { requireOrgContext } from "@/server/auth/session";
import { getRequestMeta } from "@/server/request-meta";
import { adjustInvoice, createChargeInvoice, generateDueInvoices, voidInvoice } from "./service";
import { adjustInvoiceSchema, chargeInvoiceSchema, tenancyIdSchema, voidInvoiceSchema } from "./validation";

export async function generateDueInvoicesAction(raw: unknown) {
  return runAction(tenancyIdSchema, raw, async ({ tenancyId }) => {
    const ctx = await requireOrgContext("invoice:create");
    return generateDueInvoices(db, ctx, tenancyId, await getRequestMeta());
  });
}

export async function createChargeInvoiceAction(raw: unknown) {
  return runAction(chargeInvoiceSchema, raw, async (input) => {
    const ctx = await requireOrgContext("invoice:create");
    return createChargeInvoice(db, ctx, input, await getRequestMeta());
  });
}

export async function adjustInvoiceAction(raw: unknown) {
  return runAction(adjustInvoiceSchema, raw, async (input) => {
    const ctx = await requireOrgContext("invoice:create");
    await adjustInvoice(db, ctx, input, await getRequestMeta());
  });
}

export async function voidInvoiceAction(raw: unknown) {
  return runAction(voidInvoiceSchema, raw, async (input) => {
    const ctx = await requireOrgContext("invoice:void");
    await voidInvoice(db, ctx, input, await getRequestMeta());
  });
}
