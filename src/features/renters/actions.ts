"use server";

import { db } from "@/server/db";
import { runAction } from "@/server/actions";
import { requireOrgContext } from "@/server/auth/session";
import { getRequestMeta } from "@/server/request-meta";
import { createRenter, setRenterArchived, updateRenter } from "./service";
import { createRenterSchema, renterIdSchema, updateRenterSchema } from "./validation";

export async function createRenterAction(raw: unknown) {
  return runAction(createRenterSchema, raw, async (input) => {
    const ctx = await requireOrgContext("renter:create");
    return createRenter(db, ctx, input, await getRequestMeta());
  });
}

export async function updateRenterAction(raw: unknown) {
  return runAction(updateRenterSchema, raw, async ({ renterId, renter }) => {
    const ctx = await requireOrgContext("renter:update");
    await updateRenter(db, ctx, renterId, renter, await getRequestMeta());
    return { renterId };
  });
}

export async function archiveRenterAction(raw: unknown) {
  return runAction(renterIdSchema, raw, async ({ renterId }) => {
    const ctx = await requireOrgContext("renter:archive");
    await setRenterArchived(db, ctx, renterId, true, await getRequestMeta());
    return null;
  });
}

export async function restoreRenterAction(raw: unknown) {
  return runAction(renterIdSchema, raw, async ({ renterId }) => {
    const ctx = await requireOrgContext("renter:archive");
    await setRenterArchived(db, ctx, renterId, false, await getRequestMeta());
    return null;
  });
}
