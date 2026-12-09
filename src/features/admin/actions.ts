"use server";

import { db } from "@/server/db";
import { runAction } from "@/server/actions";
import { requirePlatformAdmin } from "@/server/auth/session";
import { getRequestMeta } from "@/server/request-meta";
import { reactivateOrganization, reactivateUser, suspendOrganization, suspendUser } from "./service";
import { reactivateOrganizationSchema, reactivateUserSchema, suspendOrganizationSchema, suspendUserSchema } from "./validation";

export async function suspendOrganizationAction(raw: unknown) {
  return runAction(suspendOrganizationSchema, raw, async (input) => {
    await suspendOrganization(db, await requirePlatformAdmin(), input, await getRequestMeta());
    return null;
  });
}

export async function reactivateOrganizationAction(raw: unknown) {
  return runAction(reactivateOrganizationSchema, raw, async (input) => {
    await reactivateOrganization(db, await requirePlatformAdmin(), input, await getRequestMeta());
    return null;
  });
}

export async function suspendUserAction(raw: unknown) {
  return runAction(suspendUserSchema, raw, async (input) => {
    await suspendUser(db, await requirePlatformAdmin(), input, await getRequestMeta());
    return null;
  });
}

export async function reactivateUserAction(raw: unknown) {
  return runAction(reactivateUserSchema, raw, async (input) => {
    await reactivateUser(db, await requirePlatformAdmin(), input, await getRequestMeta());
    return null;
  });
}
