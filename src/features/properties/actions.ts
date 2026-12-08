"use server";

import { db } from "@/server/db";
import { runAction } from "@/server/actions";
import { requireOrgContext } from "@/server/auth/session";
import { getRequestMeta } from "@/server/request-meta";
import { createProperty, setPropertyArchived, setPropertyAssignments, updateProperty } from "./service";
import { createPropertySchema, propertyIdSchema, setAssignmentsSchema, updatePropertySchema } from "./validation";

export async function createPropertyAction(raw: unknown) {
  return runAction(createPropertySchema, raw, async (input) => {
    const ctx = await requireOrgContext("property:create");
    return createProperty(db, ctx, input, await getRequestMeta());
  });
}

export async function updatePropertyAction(raw: unknown) {
  return runAction(updatePropertySchema, raw, async ({ propertyId, ...input }) => {
    const ctx = await requireOrgContext("property:update");
    await updateProperty(db, ctx, propertyId, input, await getRequestMeta());
    return { propertyId };
  });
}

export async function archivePropertyAction(raw: unknown) {
  return runAction(propertyIdSchema, raw, async ({ propertyId }) => {
    const ctx = await requireOrgContext("property:archive");
    await setPropertyArchived(db, ctx, propertyId, true, await getRequestMeta());
    return null;
  });
}

export async function restorePropertyAction(raw: unknown) {
  return runAction(propertyIdSchema, raw, async ({ propertyId }) => {
    const ctx = await requireOrgContext("property:archive");
    await setPropertyArchived(db, ctx, propertyId, false, await getRequestMeta());
    return null;
  });
}

export async function setPropertyAssignmentsAction(raw: unknown) {
  return runAction(setAssignmentsSchema, raw, async ({ propertyId, memberIds }) => {
    const ctx = await requireOrgContext("member:update");
    await setPropertyAssignments(db, ctx, propertyId, memberIds, await getRequestMeta());
    return null;
  });
}
