"use server";

import { db } from "@/server/db";
import { runAction } from "@/server/actions";
import { requireOrgContext } from "@/server/auth/session";
import { getRequestMeta } from "@/server/request-meta";
import {
  activateTenancy,
  addCoRenter,
  cancelTenancy,
  createTenancy,
  giveNotice,
  removeCoRenter,
  renewTenancy,
  reviseRent,
  updateDraft,
  updateTenancyDetails,
  withdrawNotice,
} from "./service";
import {
  addCoRenterSchema,
  cancelSchema,
  createTenancySchema,
  giveNoticeSchema,
  removeCoRenterSchema,
  renewSchema,
  reviseRentSchema,
  tenancyIdSchema,
  updateDetailsSchema,
  updateDraftSchema,
} from "./validation";

export async function createTenancyAction(raw: unknown) {
  return runAction(createTenancySchema, raw, async (input) => {
    const ctx = await requireOrgContext("tenancy:create");
    return createTenancy(db, ctx, input, await getRequestMeta());
  });
}

export async function activateTenancyAction(raw: unknown) {
  return runAction(tenancyIdSchema, raw, async ({ tenancyId }) => {
    const ctx = await requireOrgContext("tenancy:activate");
    return { status: await activateTenancy(db, ctx, tenancyId, await getRequestMeta()) };
  });
}

export async function updateDraftAction(raw: unknown) {
  return runAction(updateDraftSchema, raw, async ({ tenancyId, ...terms }) => {
    const ctx = await requireOrgContext("tenancy:update");
    await updateDraft(db, ctx, tenancyId, terms, await getRequestMeta());
    return { tenancyId };
  });
}

export async function updateTenancyDetailsAction(raw: unknown) {
  return runAction(updateDetailsSchema, raw, async ({ tenancyId, ...details }) => {
    const ctx = await requireOrgContext("tenancy:update");
    await updateTenancyDetails(db, ctx, tenancyId, details, await getRequestMeta());
    return { tenancyId };
  });
}

export async function giveNoticeAction(raw: unknown) {
  return runAction(giveNoticeSchema, raw, async (input) => {
    const ctx = await requireOrgContext("tenancy:move_out");
    await giveNotice(db, ctx, input, await getRequestMeta());
    return null;
  });
}

export async function withdrawNoticeAction(raw: unknown) {
  return runAction(tenancyIdSchema, raw, async ({ tenancyId }) => {
    const ctx = await requireOrgContext("tenancy:move_out");
    await withdrawNotice(db, ctx, tenancyId, await getRequestMeta());
    return null;
  });
}

export async function renewTenancyAction(raw: unknown) {
  return runAction(renewSchema, raw, async (input) => {
    const ctx = await requireOrgContext("tenancy:update");
    await renewTenancy(db, ctx, input, await getRequestMeta());
    return null;
  });
}

export async function reviseRentAction(raw: unknown) {
  return runAction(reviseRentSchema, raw, async (input) => {
    const ctx = await requireOrgContext("tenancy:update");
    await reviseRent(db, ctx, input, await getRequestMeta());
    return null;
  });
}

export async function cancelTenancyAction(raw: unknown) {
  return runAction(cancelSchema, raw, async (input) => {
    const ctx = await requireOrgContext("tenancy:activate");
    await cancelTenancy(db, ctx, input, await getRequestMeta());
    return null;
  });
}

export async function addCoRenterAction(raw: unknown) {
  return runAction(addCoRenterSchema, raw, async (input) => {
    const ctx = await requireOrgContext("tenancy:update");
    await addCoRenter(db, ctx, input, await getRequestMeta());
    return null;
  });
}

export async function removeCoRenterAction(raw: unknown) {
  return runAction(removeCoRenterSchema, raw, async (input) => {
    const ctx = await requireOrgContext("tenancy:update");
    await removeCoRenter(db, ctx, input, await getRequestMeta());
    return null;
  });
}
