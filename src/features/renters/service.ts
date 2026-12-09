import "server-only";
import { orgTx } from "@/server/db/org-tx";
import { and, asc, count, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { properties, propertyUnits, renters, tenancies, tenancyRenters } from "@/db/schema";
import type { Database, DbOrTx } from "@/server/db";
import type { OrgContext } from "@/server/permissions/context";
import { requirePermission } from "@/server/permissions/context";
import { AccessDeniedError } from "@/server/permissions/errors";
import { renterScopeCondition } from "@/server/permissions/renter-scope";
import { propertyScopeCondition } from "@/server/permissions/property-scope";
import { writeAudit } from "@/server/audit/audit";
import { DomainError } from "@/server/actions";
import { isUniqueViolation } from "@/server/db/errors";
import type { ListRentersQuery, RenterData } from "./validation";

export const RENTER_PAGE_SIZE = 25;
type Meta = { ipAddress?: string | null; userAgent?: string | null };

export const DUPLICATE_RENTER_PHONE =
  "A renter with this mobile number already exists in your organization. Search for them instead of adding a new record.";

/** Tenancy statuses that make a renter "current" and block archiving. */
export const LIVE_TENANCY_STATUSES = ["draft", "pending_approval", "scheduled", "active", "notice_given"] as const;

function escapeLike(s: string) {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function scoped(ctx: OrgContext, ...extra: (SQL | undefined)[]) {
  return and(eq(renters.organizationId, ctx.organizationId), renterScopeCondition(ctx, renters.id, renters.createdByUserId), ...extra);
}

function toRow(r: RenterData) {
  return {
    fullName: r.fullName,
    phoneNumber: r.phoneNumber,
    email: r.email ?? null,
    address: r.address ?? null,
    occupation: r.occupation ?? null,
    occupants: r.occupants ?? null,
    emergencyContactName: r.emergencyContactName ?? null,
    emergencyContactPhone: r.emergencyContactPhone ?? null,
    emergencyContactConsent: !!(r.emergencyContactName || r.emergencyContactPhone) && r.emergencyContactConsent,
    verificationStatus: r.verificationStatus,
    verificationNotes: r.verificationNotes ?? null,
    communicationPreference: r.communicationPreference,
    notes: r.notes ?? null,
  };
}

/** Loads a renter the caller may see, or throws the generic AccessDeniedError. */
export async function getAccessibleRenter(dbx: DbOrTx, ctx: OrgContext, renterId: string) {
  requirePermission(ctx, "renter:read");
  const [row] = await dbx.select().from(renters).where(scoped(ctx, eq(renters.id, renterId))).limit(1);
  if (!row) throw new AccessDeniedError("renter_not_accessible");
  return row;
}

/** Inserts a renter inside an existing transaction (also used by tenancy creation). */
export async function insertRenter(tx: DbOrTx, ctx: OrgContext, input: RenterData, meta: Meta = {}) {
  requirePermission(ctx, "renter:create");
  let id: string;
  try {
    // Savepoint, so a duplicate phone doesn't abort an outer transaction.
    id = await (tx as Database).transaction(async (sp) => {
      const [created] = await sp
        .insert(renters)
        .values({
          ...toRow(input),
          communicationConsentAt: input.communicationConsent ? new Date() : null,
          organizationId: ctx.organizationId,
          createdByUserId: ctx.userId,
          updatedByUserId: ctx.userId,
        })
        .returning({ id: renters.id });
      return created!.id;
    });
  } catch (err) {
    if (isUniqueViolation(err, "renters_org_phone_active_uidx")) throw new DomainError(DUPLICATE_RENTER_PHONE, "DUPLICATE_PHONE");
    throw err;
  }
  await writeAudit(tx, {
    organizationId: ctx.organizationId,
    actor: { type: "user", userId: ctx.userId },
    action: "renter.created",
    entityType: "renter",
    entityId: id,
    ...meta,
  });
  return id;
}

export async function createRenter(dbx: Database, ctx: OrgContext, input: RenterData, meta: Meta = {}) {
  requirePermission(ctx, "renter:create");
  const renterId = await orgTx(dbx, ctx, (tx) => insertRenter(tx, ctx, input, meta));
  return { renterId };
}

export async function updateRenter(dbx: Database, ctx: OrgContext, renterId: string, input: RenterData, meta: Meta = {}) {
  requirePermission(ctx, "renter:update");
  try {
    await orgTx(dbx, ctx, async (tx) => {
      const before = await getAccessibleRenter(tx, ctx, renterId);
      if (before.status === "archived") throw new DomainError("Restore this renter before editing.");
      const row = toRow(input);
      // Consent timestamp: keep the original time, set it when newly given, clear it when withdrawn.
      const communicationConsentAt = input.communicationConsent ? (before.communicationConsentAt ?? new Date()) : null;
      await tx
        .update(renters)
        .set({ ...row, communicationConsentAt, updatedByUserId: ctx.userId })
        .where(and(eq(renters.organizationId, ctx.organizationId), eq(renters.id, renterId)));
      const changed = Object.entries(row)
        .filter(([k, v]) => JSON.stringify((before as Record<string, unknown>)[k]) !== JSON.stringify(v))
        .map(([k]) => k);
      if (!!before.communicationConsentAt !== !!communicationConsentAt) changed.push("communicationConsent");
      await writeAudit(tx, {
        organizationId: ctx.organizationId,
        actor: { type: "user", userId: ctx.userId },
        action: "renter.updated",
        entityType: "renter",
        entityId: renterId,
        metadata: { changedFields: changed },
        ...meta,
      });
    });
  } catch (err) {
    if (isUniqueViolation(err, "renters_org_phone_active_uidx")) throw new DomainError(DUPLICATE_RENTER_PHONE, "DUPLICATE_PHONE");
    throw err;
  }
}

/** Archive keeps all history (manifest §5.4). Blocked while the renter is on a live tenancy. */
export async function setRenterArchived(dbx: Database, ctx: OrgContext, renterId: string, archived: boolean, meta: Meta = {}) {
  requirePermission(ctx, "renter:archive");
  try {
    await orgTx(dbx, ctx, async (tx) => {
      const r = await getAccessibleRenter(tx, ctx, renterId);
      if ((r.status === "archived") === archived) return;
      if (archived) {
        const [{ live } = { live: 0 }] = await tx
          .select({ live: count() })
          .from(tenancyRenters)
          .innerJoin(tenancies, and(eq(tenancies.id, tenancyRenters.tenancyId), eq(tenancies.organizationId, tenancyRenters.organizationId)))
          .where(
            and(
              eq(tenancyRenters.organizationId, ctx.organizationId),
              eq(tenancyRenters.renterId, renterId),
              inArray(tenancies.status, [...LIVE_TENANCY_STATUSES]),
            ),
          );
        if (live > 0) throw new DomainError("This renter is on a current or draft tenancy. End or cancel it before archiving.");
      }
      await tx
        .update(renters)
        .set({ status: archived ? "archived" : "active", archivedAt: archived ? new Date() : null, updatedByUserId: ctx.userId })
        .where(and(eq(renters.organizationId, ctx.organizationId), eq(renters.id, renterId)));
      await writeAudit(tx, {
        organizationId: ctx.organizationId,
        actor: { type: "user", userId: ctx.userId },
        action: archived ? "renter.archived" : "renter.restored",
        entityType: "renter",
        entityId: renterId,
        ...meta,
      });
    });
  } catch (err) {
    if (isUniqueViolation(err, "renters_org_phone_active_uidx")) {
      throw new DomainError("Another active renter already uses this mobile number, so this one can't be restored.", "DUPLICATE_PHONE");
    }
    throw err;
  }
}

export async function listRenters(dbx: DbOrTx, ctx: OrgContext, query: ListRentersQuery) {
  requirePermission(ctx, "renter:read");
  const filters: (SQL | undefined)[] = [eq(renters.status, query.status)];
  if (query.q) {
    const like = `%${escapeLike(query.q)}%`;
    const digits = query.q.replace(/\D/g, "");
    filters.push(or(ilike(renters.fullName, like), ilike(renters.email, like), digits.length >= 4 ? ilike(renters.phoneNumber, `%${digits}%`) : undefined));
  }
  const where = scoped(ctx, ...filters);
  // Current home: the live tenancy (if any) for each renter. The outer table is named
  // explicitly: Drizzle leaves select-list columns unqualified in single-table queries.
  const current = sql<string | null>`(
    select p.name || ' · ' || u.name from tenancy_renters tr
    join tenancies t on t.id = tr.tenancy_id
    join property_units u on u.id = t.unit_id
    join properties p on p.id = t.property_id
    where tr.renter_id = "renters"."id" and tr.organization_id = "renters"."organization_id"
      and t.status in ('scheduled', 'active', 'notice_given')
    order by t.start_date desc limit 1)`;
  const [rows, [totalRow]] = await Promise.all([
    dbx
      .select({
        id: renters.id,
        fullName: renters.fullName,
        phoneNumber: renters.phoneNumber,
        email: renters.email,
        verificationStatus: renters.verificationStatus,
        status: renters.status,
        currentHome: current,
      })
      .from(renters)
      .where(where)
      .orderBy(asc(sql`lower(${renters.fullName})`))
      .limit(RENTER_PAGE_SIZE)
      .offset((query.page - 1) * RENTER_PAGE_SIZE),
    dbx.select({ total: count() }).from(renters).where(where),
  ]);
  return { rows, total: totalRow?.total ?? 0, page: query.page, pageSize: RENTER_PAGE_SIZE };
}

/** Active renters for pickers (tenancy creation, co-renters). */
export async function listRenterOptions(dbx: DbOrTx, ctx: OrgContext) {
  requirePermission(ctx, "renter:read");
  return dbx
    .select({ id: renters.id, fullName: renters.fullName, phoneNumber: renters.phoneNumber })
    .from(renters)
    .where(scoped(ctx, eq(renters.status, "active")))
    .orderBy(asc(sql`lower(${renters.fullName})`))
    .limit(1000);
}

/** A renter's tenancies (current and past) the caller may see. */
export async function listRenterTenancies(dbx: DbOrTx, ctx: OrgContext, renterId: string) {
  await getAccessibleRenter(dbx, ctx, renterId);
  return dbx
    .select({
      id: tenancies.id,
      status: tenancies.status,
      startDate: tenancies.startDate,
      endDate: tenancies.endDate,
      isPrimary: tenancyRenters.isPrimary,
      unitName: propertyUnits.name,
      propertyName: properties.name,
    })
    .from(tenancyRenters)
    .innerJoin(tenancies, and(eq(tenancies.id, tenancyRenters.tenancyId), eq(tenancies.organizationId, tenancyRenters.organizationId)))
    .innerJoin(propertyUnits, eq(propertyUnits.id, tenancies.unitId))
    .innerJoin(properties, eq(properties.id, tenancies.propertyId))
    .where(and(eq(tenancyRenters.organizationId, ctx.organizationId), eq(tenancyRenters.renterId, renterId), propertyScopeCondition(ctx, tenancies.propertyId)))
    .orderBy(desc(tenancies.startDate));
}

export async function countRenters(dbx: DbOrTx, ctx: OrgContext) {
  const [r] = await dbx.select({ n: count() }).from(renters).where(scoped(ctx, eq(renters.status, "active")));
  return r?.n ?? 0;
}
