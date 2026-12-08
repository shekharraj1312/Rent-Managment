"use server";

import { db } from "@/server/db";
import { runAction } from "@/server/actions";
import { requireOrgContext } from "@/server/auth/session";
import { getRequestMeta } from "@/server/request-meta";
import { createUnit, setUnitStatus, updateUnit } from "./service";
import { createUnitSchema, setUnitStatusSchema, updateUnitSchema } from "./validation";

export async function createUnitAction(raw: unknown) {
  return runAction(createUnitSchema, raw, async ({ propertyId, unit }) => {
    const ctx = await requireOrgContext("unit:create");
    return createUnit(db, ctx, propertyId, unit, await getRequestMeta());
  });
}

export async function updateUnitAction(raw: unknown) {
  return runAction(updateUnitSchema, raw, async ({ unitId, unit }) => {
    const ctx = await requireOrgContext("unit:update");
    await updateUnit(db, ctx, unitId, unit, await getRequestMeta());
    return { unitId };
  });
}

export async function setUnitStatusAction(raw: unknown) {
  return runAction(setUnitStatusSchema, raw, async ({ unitId, status }) => {
    const ctx = await requireOrgContext();
    await setUnitStatus(db, ctx, unitId, status, await getRequestMeta());
    return null;
  });
}
