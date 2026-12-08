"use server";

import { headers } from "next/headers";
import { auth } from "@/server/auth/auth";
import { requireSession } from "@/server/auth/session";
import { db } from "@/server/db";
import { runAction } from "@/server/actions";
import { getRequestMeta } from "@/server/request-meta";
import { resolveOrgContext } from "@/server/permissions/context";
import { writeAudit } from "@/server/audit/audit";
import { createOrganization } from "./service";
import { createOrganizationSchema, switchOrganizationSchema } from "./validation";

export async function createOrganizationAction(raw: unknown) {
  return runAction(createOrganizationSchema, raw, async (input) => {
    const session = await requireSession();
    const meta = await getRequestMeta();
    const { organizationId } = await createOrganization(db, { userId: session.user.id, input, ...meta });
    await auth.api.setActiveOrganization({ headers: await headers(), body: { organizationId } });
    return { organizationId };
  });
}

export async function switchOrganizationAction(raw: unknown) {
  return runAction(switchOrganizationSchema, raw, async ({ organizationId }) => {
    const session = await requireSession();
    // Our check first: requires an ACTIVE membership (Better Auth only checks existence).
    const ctx = await resolveOrgContext(db, { userId: session.user.id, organizationId });
    await auth.api.setActiveOrganization({ headers: await headers(), body: { organizationId } });
    const meta = await getRequestMeta();
    await writeAudit(db, {
      organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "organization.switched_to",
      entityType: "organization",
      entityId: organizationId,
      ...meta,
    });
    return { organizationId };
  });
}
