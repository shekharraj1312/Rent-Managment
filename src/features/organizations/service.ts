import "server-only";
import { orgTx } from "@/server/db/org-tx";
import { and, asc, eq, sql } from "drizzle-orm";
import { member, organization, organizationSettings, user } from "@/db/schema";
import type { Database } from "@/server/db";
import { writeAudit } from "@/server/audit/audit";
import { requirePermission, type OrgContext } from "@/server/permissions/context";
import { newId } from "@/lib/ids";
import { DomainError } from "@/server/actions";
import type { BillingSettingsData, CreateOrganizationData, ReminderSettingsData } from "./validation";

export function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const suffix = Math.random().toString(36).slice(2, 8);
  return `${base || "org"}-${suffix}`;
}

/**
 * Creates the organization, the owner membership, settings and the audit
 * event in ONE transaction. Better Auth's /organization/create endpoint is
 * disabled so this is the only creation path (docs/DECISIONS.md ADR-006).
 */
export async function createOrganization(
  dbx: Database,
  args: { userId: string; input: CreateOrganizationData; ipAddress?: string | null; userAgent?: string | null },
): Promise<{ organizationId: string }> {
  const { userId, input } = args;
  return dbx.transaction(async (tx) => {
    const organizationId = newId();
    const now = new Date();
    await tx.insert(organization).values({
      id: organizationId,
      name: input.organizationName,
      slug: slugify(input.organizationName),
      createdAt: now,
    });
    await tx.insert(member).values({
      id: newId(),
      organizationId,
      userId,
      role: "owner",
      status: "active",
      createdAt: now,
    });
    await tx.insert(organizationSettings).values({
      organizationId,
      ownerName: input.ownerName,
      city: input.city,
      state: input.state,
      contactPhone: input.contactPhone ?? null,
      contactEmail: input.contactEmail ?? null,
      updatedByUserId: userId,
    });
    // Phone-first sign-ups start with an empty name; fill it from onboarding.
    await tx
      .update(user)
      .set({ name: input.ownerName })
      .where(and(eq(user.id, userId), sql`coalesce(${user.name}, '') = ''`));
    await writeAudit(tx, {
      organizationId,
      actor: { type: "user", userId },
      action: "organization.created",
      entityType: "organization",
      entityId: organizationId,
      metadata: { name: input.organizationName, city: input.city, state: input.state },
      ipAddress: args.ipAddress,
      userAgent: args.userAgent,
    });
    return { organizationId };
  });
}

/** Organizations where the user has an ACTIVE membership. */
export async function listMyOrganizations(dbx: Database, userId: string) {
  return dbx
    .select({
      id: organization.id,
      name: organization.name,
      role: member.role,
      suspended: sql<boolean>`${organizationSettings.suspendedAt} is not null`,
    })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .leftJoin(organizationSettings, eq(organizationSettings.organizationId, member.organizationId))
    .where(and(eq(member.userId, userId), eq(member.status, "active")))
    .orderBy(asc(organization.name));
}

export async function getOrganizationSettings(dbx: Database, organizationId: string) {
  const [row] = await dbx
    .select()
    .from(organizationSettings)
    .where(eq(organizationSettings.organizationId, organizationId))
    .limit(1);
  return row ?? null;
}

/** Owner/admin: edit organization name and settings (M2). */
export async function updateOrganizationSettings(
  dbx: Database,
  ctx: OrgContext,
  input: CreateOrganizationData,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
) {
  requirePermission(ctx, "settings:update");
  requirePermission(ctx, "organization:update");
  await orgTx(dbx, ctx, async (tx) => {
    await tx.update(organization).set({ name: input.organizationName }).where(eq(organization.id, ctx.organizationId));
    const values = {
      ownerName: input.ownerName,
      city: input.city,
      state: input.state,
      contactPhone: input.contactPhone ?? null,
      contactEmail: input.contactEmail ?? null,
      updatedByUserId: ctx.userId,
    };
    await tx
      .insert(organizationSettings)
      .values({ organizationId: ctx.organizationId, ...values })
      .onConflictDoUpdate({ target: organizationSettings.organizationId, set: values });
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "organization.settings_updated",
      entityType: "organization",
      entityId: ctx.organizationId,
      metadata: { name: input.organizationName, city: input.city, state: input.state },
      ...meta,
    });
  });
}

/** Owner/admin: billing settings (M4). The PAN is shown on receipts, never logged. */
export async function updateBillingSettings(
  dbx: Database,
  ctx: OrgContext,
  input: BillingSettingsData,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
) {
  requirePermission(ctx, "settings:update");
  await orgTx(dbx, ctx, async (tx) => {
    const [updated] = await tx
      .update(organizationSettings)
      .set({ landlordPan: input.landlordPan ?? null, invoiceLeadDays: input.invoiceLeadDays, updatedByUserId: ctx.userId })
      .where(eq(organizationSettings.organizationId, ctx.organizationId))
      .returning({ id: organizationSettings.organizationId });
    if (!updated) throw new DomainError("Save the organization details first.");
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "organization.billing_settings_updated",
      entityType: "organization",
      entityId: ctx.organizationId,
      metadata: { panSet: Boolean(input.landlordPan), invoiceLeadDays: input.invoiceLeadDays },
      ...meta,
    });
  });
}

export async function updateReminderSettings(
  dbx: Database,
  ctx: OrgContext,
  input: ReminderSettingsData,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
) {
  requirePermission(ctx, "settings:update");
  await orgTx(dbx, ctx, async (tx) => {
    const [updated] = await tx
      .update(organizationSettings)
      .set({ ...input, updatedByUserId: ctx.userId })
      .where(eq(organizationSettings.organizationId, ctx.organizationId))
      .returning({ id: organizationSettings.organizationId });
    if (!updated) throw new DomainError("Save the organization details first.");
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "organization.reminder_settings_updated",
      entityType: "organization",
      entityId: ctx.organizationId,
      metadata: { ...input },
      ...meta,
    });
  });
}
