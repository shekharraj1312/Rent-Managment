import "server-only";
import { orgTx } from "@/server/db/org-tx";
import { and, asc, count, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { member, properties, propertyAssignments, propertyUnits, user } from "@/db/schema";
import type { Database, DbOrTx } from "@/server/db";
import type { OrgContext } from "@/server/permissions/context";
import { requirePermission } from "@/server/permissions/context";
import { AccessDeniedError } from "@/server/permissions/errors";
import { propertyScopeCondition } from "@/server/permissions/property-scope";
import { writeAudit } from "@/server/audit/audit";
import { DomainError } from "@/server/actions";
import { isUniqueViolation } from "@/server/db/errors";
import type { CreatePropertyData, ListPropertiesQuery, PropertyData } from "./validation";
import { propertyHasHoldingTenancy } from "@/features/tenancies/holding";

export const PAGE_SIZE = 20;

type Meta = { ipAddress?: string | null; userAgent?: string | null };

function escapeLike(s: string) {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Base condition for every property read: own organization + property-manager scope. */
function scoped(ctx: OrgContext, ...extra: (SQL | undefined)[]) {
  return and(eq(properties.organizationId, ctx.organizationId), propertyScopeCondition(ctx, properties.id), ...extra);
}

function toRow(input: PropertyData) {
  return {
    name: input.name,
    type: input.type,
    addressLine1: input.addressLine1,
    addressLine2: input.addressLine2 ?? null,
    locality: input.locality ?? null,
    city: input.city,
    district: input.district ?? null,
    state: input.state,
    pinCode: input.pinCode,
    latitude: input.latitude ?? null,
    longitude: input.longitude ?? null,
    description: input.description ?? null,
    amenities: input.amenities,
    ownerName: input.ownerName ?? null,
    ownerPhone: input.ownerPhone ?? null,
  };
}

const DUPLICATE_NAME = "You already have a property with this name. Use a different name.";

/**
 * Loads one property the caller may access, or throws AccessDeniedError
 * (same error for "other organization", "not assigned" and "does not exist").
 */
export async function getAccessibleProperty(dbx: DbOrTx, ctx: OrgContext, propertyId: string) {
  const [row] = await dbx.select().from(properties).where(scoped(ctx, eq(properties.id, propertyId))).limit(1);
  if (!row) throw new AccessDeniedError("property_not_accessible");
  return row;
}

export async function createProperty(dbx: Database, ctx: OrgContext, input: CreatePropertyData, meta: Meta = {}) {
  requirePermission(ctx, "property:create");
  try {
    return await orgTx(dbx, ctx, async (tx) => {
      const [created] = await tx
        .insert(properties)
        .values({ ...toRow(input), organizationId: ctx.organizationId, createdByUserId: ctx.userId, updatedByUserId: ctx.userId })
        .returning({ id: properties.id });
      const propertyId = created!.id;
      let unitId: string | undefined;
      if (input.createSingleUnit) {
        const [unit] = await tx
          .insert(propertyUnits)
          .values({
            organizationId: ctx.organizationId,
            propertyId,
            name: "Whole property",
            configuration: "Whole property",
            createdByUserId: ctx.userId,
            updatedByUserId: ctx.userId,
          })
          .returning({ id: propertyUnits.id });
        unitId = unit!.id;
      }
      await writeAudit(tx, {
        organizationId: ctx.organizationId,
        actor: { type: "user", userId: ctx.userId },
        action: "property.created",
        entityType: "property",
        entityId: propertyId,
        metadata: { name: input.name, type: input.type, city: input.city, singleUnitId: unitId ?? null },
        ...meta,
      });
      return { propertyId };
    });
  } catch (err) {
    if (isUniqueViolation(err, "properties_org_name_uidx")) throw new DomainError(DUPLICATE_NAME, "DUPLICATE_NAME");
    throw err;
  }
}

export async function updateProperty(dbx: Database, ctx: OrgContext, propertyId: string, input: PropertyData, meta: Meta = {}) {
  requirePermission(ctx, "property:update");
  try {
    return await orgTx(dbx, ctx, async (tx) => {
      const before = await getAccessibleProperty(tx, ctx, propertyId);
      if (before.status === "archived") throw new DomainError("Restore this property before editing it.");
      await tx
        .update(properties)
        .set({ ...toRow(input), updatedByUserId: ctx.userId })
        .where(and(eq(properties.organizationId, ctx.organizationId), eq(properties.id, propertyId)));
      const changed = Object.entries(toRow(input))
        .filter(([k, v]) => JSON.stringify((before as Record<string, unknown>)[k]) !== JSON.stringify(v))
        .map(([k]) => k);
      await writeAudit(tx, {
        organizationId: ctx.organizationId,
        actor: { type: "user", userId: ctx.userId },
        action: "property.updated",
        entityType: "property",
        entityId: propertyId,
        metadata: { changedFields: changed },
        ...meta,
      });
    });
  } catch (err) {
    if (isUniqueViolation(err, "properties_org_name_uidx")) throw new DomainError(DUPLICATE_NAME, "DUPLICATE_NAME");
    throw err;
  }
}

/** Archive instead of delete (manifest §5.2). Blocked while any unit is occupied. */
export async function setPropertyArchived(dbx: Database, ctx: OrgContext, propertyId: string, archived: boolean, meta: Meta = {}) {
  requirePermission(ctx, "property:archive");
  await orgTx(dbx, ctx, async (tx) => {
    const p = await getAccessibleProperty(tx, ctx, propertyId);
    if (archived && p.status === "archived") return;
    if (!archived && p.status === "active") return;
    if (archived) {
      const [{ occupied } = { occupied: 0 }] = await tx
        .select({ occupied: count() })
        .from(propertyUnits)
        .where(and(eq(propertyUnits.organizationId, ctx.organizationId), eq(propertyUnits.propertyId, propertyId), eq(propertyUnits.status, "occupied")));
      if (occupied > 0) throw new DomainError("This property has occupied units. Move tenants out before archiving it.");
      if (await propertyHasHoldingTenancy(tx, ctx.organizationId, propertyId)) {
        throw new DomainError("This property has current or upcoming tenancies. End or cancel them before archiving it.");
      }
    }
    await tx
      .update(properties)
      .set({ status: archived ? "archived" : "active", archivedAt: archived ? new Date() : null, updatedByUserId: ctx.userId })
      .where(and(eq(properties.organizationId, ctx.organizationId), eq(properties.id, propertyId)));
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: archived ? "property.archived" : "property.restored",
      entityType: "property",
      entityId: propertyId,
      ...meta,
    });
  });
}

export async function listProperties(dbx: DbOrTx, ctx: OrgContext, query: ListPropertiesQuery) {
  requirePermission(ctx, "property:read");
  const filters: (SQL | undefined)[] = [eq(properties.status, query.status)];
  if (query.q) {
    const like = `%${escapeLike(query.q)}%`;
    filters.push(or(ilike(properties.name, like), ilike(properties.locality, like), ilike(properties.addressLine1, like)));
  }
  if (query.city) filters.push(ilike(properties.city, escapeLike(query.city)));
  if (query.type) filters.push(eq(properties.type, query.type));
  const where = scoped(ctx, ...filters);

  const unitCounts = dbx
    .select({
      propertyId: propertyUnits.propertyId,
      total: sql<number>`count(*) filter (where ${propertyUnits.status} <> 'inactive')`.as("total"),
      occupied: sql<number>`count(*) filter (where ${propertyUnits.status} = 'occupied')`.as("occupied"),
      vacant: sql<number>`count(*) filter (where ${propertyUnits.status} = 'vacant')`.as("vacant"),
    })
    .from(propertyUnits)
    .where(eq(propertyUnits.organizationId, ctx.organizationId))
    .groupBy(propertyUnits.propertyId)
    .as("unit_counts");

  const [rows, [totalRow]] = await Promise.all([
    dbx
      .select({
        id: properties.id,
        name: properties.name,
        type: properties.type,
        locality: properties.locality,
        city: properties.city,
        status: properties.status,
        units: sql<number>`coalesce(${unitCounts.total}, 0)::int`,
        occupied: sql<number>`coalesce(${unitCounts.occupied}, 0)::int`,
        vacant: sql<number>`coalesce(${unitCounts.vacant}, 0)::int`,
      })
      .from(properties)
      .leftJoin(unitCounts, eq(unitCounts.propertyId, properties.id))
      .where(where)
      .orderBy(asc(sql`lower(${properties.name})`))
      .limit(PAGE_SIZE)
      .offset((query.page - 1) * PAGE_SIZE),
    dbx.select({ total: count() }).from(properties).where(where),
  ]);
  return { rows, total: totalRow?.total ?? 0, page: query.page, pageSize: PAGE_SIZE };
}

/** Cities present in the caller's accessible properties, for the filter dropdown. */
export async function listPropertyCities(dbx: DbOrTx, ctx: OrgContext) {
  const rows = await dbx
    .selectDistinct({ city: properties.city })
    .from(properties)
    .where(scoped(ctx))
    .orderBy(asc(properties.city));
  return rows.map((r) => r.city);
}

/** Lightweight list for dropdowns (e.g. unit filters). */
export async function listPropertyOptions(dbx: DbOrTx, ctx: OrgContext, opts: { includeArchived?: boolean } = {}) {
  return dbx
    .select({ id: properties.id, name: properties.name, status: properties.status })
    .from(properties)
    .where(scoped(ctx, opts.includeArchived ? undefined : eq(properties.status, "active")))
    .orderBy(asc(sql`lower(${properties.name})`));
}

export async function getPropertyOccupancy(dbx: DbOrTx, ctx: OrgContext, propertyId: string) {
  const rows = await dbx
    .select({ status: propertyUnits.status, n: count() })
    .from(propertyUnits)
    .where(and(eq(propertyUnits.organizationId, ctx.organizationId), eq(propertyUnits.propertyId, propertyId)))
    .groupBy(propertyUnits.status);
  const by = Object.fromEntries(rows.map((r) => [r.status, r.n])) as Partial<Record<string, number>>;
  const total = rows.filter((r) => r.status !== "inactive").reduce((s, r) => s + r.n, 0);
  return {
    total,
    occupied: by.occupied ?? 0,
    vacant: by.vacant ?? 0,
    reserved: by.reserved ?? 0,
    maintenance: by.maintenance ?? 0,
    inactive: by.inactive ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Property-manager assignments
// ---------------------------------------------------------------------------

export async function listPropertyAssignments(dbx: DbOrTx, ctx: OrgContext, propertyId: string) {
  await getAccessibleProperty(dbx, ctx, propertyId);
  return dbx
    .select({ memberId: propertyAssignments.memberId, name: user.name, phoneNumber: user.phoneNumber, email: user.email })
    .from(propertyAssignments)
    .innerJoin(member, eq(member.id, propertyAssignments.memberId))
    .innerJoin(user, eq(user.id, member.userId))
    .where(and(eq(propertyAssignments.organizationId, ctx.organizationId), eq(propertyAssignments.propertyId, propertyId)))
    .orderBy(asc(user.name));
}

/** Active property managers in the organization (candidates for assignment). */
export async function listAssignableManagers(dbx: DbOrTx, ctx: OrgContext) {
  return dbx
    .select({ memberId: member.id, name: user.name, phoneNumber: user.phoneNumber, email: user.email })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(and(eq(member.organizationId, ctx.organizationId), eq(member.role, "property_manager"), eq(member.status, "active")))
    .orderBy(asc(user.name));
}

/** Replaces the set of managers assigned to a property. Owner/admin only. */
export async function setPropertyAssignments(dbx: Database, ctx: OrgContext, propertyId: string, memberIds: string[], meta: Meta = {}) {
  requirePermission(ctx, "member:update");
  const unique = Array.from(new Set(memberIds));
  await orgTx(dbx, ctx, async (tx) => {
    await getAccessibleProperty(tx, ctx, propertyId);
    if (unique.length) {
      const valid = await tx
        .select({ id: member.id })
        .from(member)
        .where(
          and(
            eq(member.organizationId, ctx.organizationId),
            inArray(member.id, unique),
            eq(member.role, "property_manager"),
            eq(member.status, "active"),
          ),
        );
      if (valid.length !== unique.length) throw new AccessDeniedError("invalid_assignee");
    }
    const before = await tx
      .select({ memberId: propertyAssignments.memberId })
      .from(propertyAssignments)
      .where(and(eq(propertyAssignments.organizationId, ctx.organizationId), eq(propertyAssignments.propertyId, propertyId)));
    await tx
      .delete(propertyAssignments)
      .where(and(eq(propertyAssignments.organizationId, ctx.organizationId), eq(propertyAssignments.propertyId, propertyId)));
    if (unique.length) {
      await tx.insert(propertyAssignments).values(
        unique.map((memberId) => ({ organizationId: ctx.organizationId, propertyId, memberId, createdByUserId: ctx.userId })),
      );
    }
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "property.assignments_changed",
      entityType: "property",
      entityId: propertyId,
      metadata: { before: before.map((b) => b.memberId), after: unique },
      ...meta,
    });
  });
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export async function getPortfolioSummary(dbx: DbOrTx, ctx: OrgContext) {
  const [p] = await dbx.select({ n: count() }).from(properties).where(scoped(ctx, eq(properties.status, "active")));
  const [u] = await dbx
    .select({
      total: sql<number>`count(*) filter (where ${propertyUnits.status} <> 'inactive')::int`,
      occupied: sql<number>`count(*) filter (where ${propertyUnits.status} = 'occupied')::int`,
      vacant: sql<number>`count(*) filter (where ${propertyUnits.status} = 'vacant')::int`,
    })
    .from(propertyUnits)
    .innerJoin(properties, and(eq(properties.id, propertyUnits.propertyId), eq(properties.organizationId, propertyUnits.organizationId)))
    .where(scoped(ctx, eq(properties.status, "active")));
  const total = u?.total ?? 0;
  const occupied = u?.occupied ?? 0;
  return {
    properties: p?.n ?? 0,
    units: total,
    occupied,
    vacant: u?.vacant ?? 0,
    occupancyRate: total === 0 ? null : Math.round((occupied / total) * 100),
  };
}

