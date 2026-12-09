import "server-only";
import { orgTx } from "@/server/db/org-tx";
import { and, asc, count, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { properties, propertyUnits } from "@/db/schema";
import type { Database, DbOrTx } from "@/server/db";
import type { OrgContext } from "@/server/permissions/context";
import { requirePermission } from "@/server/permissions/context";
import { AccessDeniedError } from "@/server/permissions/errors";
import { propertyScopeCondition } from "@/server/permissions/property-scope";
import { writeAudit } from "@/server/audit/audit";
import { DomainError } from "@/server/actions";
import { isUniqueViolation } from "@/server/db/errors";
import { getAccessibleProperty } from "@/features/properties/service";
import { unitHasHoldingTenancy } from "@/features/tenancies/holding";
import type { ManualUnitStatus } from "./constants";
import type { ListUnitsQuery, UnitData } from "./validation";

export const UNIT_PAGE_SIZE = 25;
type Meta = { ipAddress?: string | null; userAgent?: string | null };
const DUPLICATE = "This property already has a unit with that name. Use a different name or number.";

function escapeLike(s: string) {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function scoped(ctx: OrgContext, ...extra: (SQL | undefined)[]) {
  return and(eq(propertyUnits.organizationId, ctx.organizationId), propertyScopeCondition(ctx, propertyUnits.propertyId), ...extra);
}

function toRow(u: UnitData) {
  return {
    name: u.name,
    floor: u.floor ?? null,
    configuration: u.configuration ?? null,
    area: u.area ?? null,
    areaUnit: u.area ? (u.areaUnit ?? null) : null,
    furnishing: u.furnishing,
    expectedRentPaise: u.expectedRent ?? null,
    defaultDepositPaise: u.defaultDeposit ?? null,
    notes: u.notes ?? null,
  };
}

export async function getAccessibleUnit(dbx: DbOrTx, ctx: OrgContext, unitId: string) {
  const [row] = await dbx
    .select({ unit: propertyUnits, property: { id: properties.id, name: properties.name, status: properties.status, city: properties.city } })
    .from(propertyUnits)
    .innerJoin(properties, and(eq(properties.id, propertyUnits.propertyId), eq(properties.organizationId, propertyUnits.organizationId)))
    .where(scoped(ctx, eq(propertyUnits.id, unitId)))
    .limit(1);
  if (!row) throw new AccessDeniedError("unit_not_accessible");
  return row;
}

export async function createUnit(dbx: Database, ctx: OrgContext, propertyId: string, input: UnitData, meta: Meta = {}) {
  requirePermission(ctx, "unit:create");
  try {
    return await orgTx(dbx, ctx, async (tx) => {
      const property = await getAccessibleProperty(tx, ctx, propertyId);
      if (property.status === "archived") throw new DomainError("This property is archived. Restore it before adding units.");
      const [created] = await tx
        .insert(propertyUnits)
        .values({ ...toRow(input), organizationId: ctx.organizationId, propertyId, createdByUserId: ctx.userId, updatedByUserId: ctx.userId })
        .returning({ id: propertyUnits.id });
      await writeAudit(tx, {
        organizationId: ctx.organizationId,
        actor: { type: "user", userId: ctx.userId },
        action: "unit.created",
        entityType: "unit",
        entityId: created!.id,
        metadata: { propertyId, name: input.name },
        ...meta,
      });
      return { unitId: created!.id };
    });
  } catch (err) {
    if (isUniqueViolation(err, "property_units_property_name_uidx")) throw new DomainError(DUPLICATE, "DUPLICATE_NAME");
    throw err;
  }
}

export async function updateUnit(dbx: Database, ctx: OrgContext, unitId: string, input: UnitData, meta: Meta = {}) {
  requirePermission(ctx, "unit:update");
  try {
    await orgTx(dbx, ctx, async (tx) => {
      const { unit, property } = await getAccessibleUnit(tx, ctx, unitId);
      if (property.status === "archived") throw new DomainError("This property is archived. Restore it before editing units.");
      const next = toRow(input);
      await tx
        .update(propertyUnits)
        .set({ ...next, updatedByUserId: ctx.userId })
        .where(and(eq(propertyUnits.organizationId, ctx.organizationId), eq(propertyUnits.id, unitId)));
      const changed = Object.entries(next)
        .filter(([k, v]) => String((unit as Record<string, unknown>)[k] ?? "") !== String(v ?? ""))
        .map(([k]) => k);
      await writeAudit(tx, {
        organizationId: ctx.organizationId,
        actor: { type: "user", userId: ctx.userId },
        action: "unit.updated",
        entityType: "unit",
        entityId: unitId,
        metadata: { changedFields: changed },
        ...meta,
      });
    });
  } catch (err) {
    if (isUniqueViolation(err, "property_units_property_name_uidx")) throw new DomainError(DUPLICATE, "DUPLICATE_NAME");
    throw err;
  }
}

/**
 * Manual status changes. "occupied" can neither be set nor left by hand:
 * tenancies own that state (manifest §5.3: status must not contradict tenancy).
 */
export async function setUnitStatus(dbx: Database, ctx: OrgContext, unitId: string, status: ManualUnitStatus, meta: Meta = {}) {
  requirePermission(ctx, status === "inactive" ? "unit:archive" : "unit:update");
  await orgTx(dbx, ctx, async (tx) => {
    const { unit, property } = await getAccessibleUnit(tx, ctx, unitId);
    if (unit.status === status) return;
    if (unit.status === "occupied") throw new DomainError("This unit is occupied. End the tenancy to change its status.");
    if (property.status === "archived") throw new DomainError("This property is archived. Restore it first.");
    // Lock + re-check guards against a concurrent tenancy activation (M3).
    const [locked] = await tx
      .select({ status: propertyUnits.status })
      .from(propertyUnits)
      .where(and(eq(propertyUnits.organizationId, ctx.organizationId), eq(propertyUnits.id, unitId)))
      .for("update");
    if (locked?.status === "occupied") throw new DomainError("This unit is occupied. End the tenancy to change its status.");
    if (await unitHasHoldingTenancy(tx, ctx.organizationId, unitId)) {
      throw new DomainError("This unit has a current or upcoming tenancy. Cancel or end it before changing the status.");
    }
    await tx
      .update(propertyUnits)
      .set({ status, updatedByUserId: ctx.userId })
      .where(and(eq(propertyUnits.organizationId, ctx.organizationId), eq(propertyUnits.id, unitId)));
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "unit.status_changed",
      entityType: "unit",
      entityId: unitId,
      metadata: { from: unit.status, to: status },
      ...meta,
    });
  });
}

export async function listUnits(dbx: DbOrTx, ctx: OrgContext, query: ListUnitsQuery & { includeInactive?: boolean }) {
  requirePermission(ctx, "unit:read");
  const filters: (SQL | undefined)[] = [];
  if (query.propertyId) filters.push(eq(propertyUnits.propertyId, query.propertyId));
  if (query.status) filters.push(eq(propertyUnits.status, query.status));
  else if (!query.includeInactive) filters.push(sql`${propertyUnits.status} <> 'inactive'`);
  if (query.q) {
    const like = `%${escapeLike(query.q)}%`;
    filters.push(or(ilike(propertyUnits.name, like), ilike(propertyUnits.configuration, like), ilike(properties.name, like)));
  }
  const where = scoped(ctx, ...filters);
  const join = and(eq(properties.id, propertyUnits.propertyId), eq(properties.organizationId, propertyUnits.organizationId));
  const [rows, [totalRow]] = await Promise.all([
    dbx
      .select({
        id: propertyUnits.id,
        name: propertyUnits.name,
        floor: propertyUnits.floor,
        configuration: propertyUnits.configuration,
        status: propertyUnits.status,
        expectedRentPaise: propertyUnits.expectedRentPaise,
        propertyId: properties.id,
        propertyName: properties.name,
        propertyStatus: properties.status,
      })
      .from(propertyUnits)
      .innerJoin(properties, join)
      .where(where)
      .orderBy(asc(sql`lower(${properties.name})`), asc(sql`lower(${propertyUnits.name})`))
      .limit(UNIT_PAGE_SIZE)
      .offset((query.page - 1) * UNIT_PAGE_SIZE),
    dbx.select({ total: count() }).from(propertyUnits).innerJoin(properties, join).where(where),
  ]);
  return { rows, total: totalRow?.total ?? 0, page: query.page, pageSize: UNIT_PAGE_SIZE };
}

/** Units that can take a tenancy (active property, not inactive), for pickers. */
export async function listUnitOptions(dbx: DbOrTx, ctx: OrgContext) {
  requirePermission(ctx, "unit:read");
  return dbx
    .select({
      id: propertyUnits.id,
      name: propertyUnits.name,
      status: propertyUnits.status,
      expectedRentPaise: propertyUnits.expectedRentPaise,
      defaultDepositPaise: propertyUnits.defaultDepositPaise,
      propertyId: propertyUnits.propertyId,
      propertyName: properties.name,
    })
    .from(propertyUnits)
    .innerJoin(properties, and(eq(properties.id, propertyUnits.propertyId), eq(properties.organizationId, propertyUnits.organizationId)))
    .where(scoped(ctx, eq(properties.status, "active"), sql`${propertyUnits.status} <> 'inactive'`))
    .orderBy(asc(sql`lower(${properties.name})`), asc(sql`lower(${propertyUnits.name})`))
    .limit(2000);
}
