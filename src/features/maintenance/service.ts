import "server-only";
import { orgTx } from "@/server/db/org-tx";
import { and, asc, count, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { maintenanceComments, maintenanceTickets, properties, propertyUnits, tenancies, user } from "@/db/schema";
import type { Database, DbOrTx } from "@/server/db";
import type { OrgContext } from "@/server/permissions/context";
import { requirePermission } from "@/server/permissions/context";
import { AccessDeniedError } from "@/server/permissions/errors";
import { propertyScopeCondition } from "@/server/permissions/property-scope";
import { linkFor, renterTenancyCondition, type RenterContext } from "@/server/permissions/renter-context";
import { writeAudit } from "@/server/audit/audit";
import { DomainError } from "@/server/actions";
import { deliverEmails, notifyRenters, notifyStaff } from "@/features/notifications/service";
import { NEXT_STATUSES, STATUS_LABELS, type MaintenanceStatus } from "./status";
import type { CreateTicketData, ListTicketsQuery, RaiseTicketData } from "./validation";

export const TICKET_PAGE_SIZE = 25;
type Meta = { ipAddress?: string | null; userAgent?: string | null };

function scoped(ctx: OrgContext, ...extra: (SQL | undefined)[]) {
  return and(eq(maintenanceTickets.organizationId, ctx.organizationId), propertyScopeCondition(ctx, maintenanceTickets.propertyId), ...extra);
}

const renterNameSql = sql<string | null>`(select r.full_name from renters r where r.id = "maintenance_tickets"."raised_by_renter_id")`;
const tenancyRenterSql = sql<string | null>`(select r.full_name from tenancy_renters tr join renters r on r.id = tr.renter_id
  where tr.tenancy_id = "maintenance_tickets"."tenancy_id" and tr.is_primary limit 1)`;

/* ------------------------------------------------------------------ */
/* Staff                                                               */
/* ------------------------------------------------------------------ */

export async function listTickets(dbx: DbOrTx, ctx: OrgContext, query: ListTicketsQuery) {
  requirePermission(ctx, "maintenance:read");
  const filters: (SQL | undefined)[] = [];
  if (query.view === "active") filters.push(inArray(maintenanceTickets.status, ["open", "in_progress"]));
  else if (query.view !== "all") filters.push(eq(maintenanceTickets.status, query.view));
  if (query.propertyId) filters.push(eq(maintenanceTickets.propertyId, query.propertyId));
  if (query.q) {
    const like = `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    filters.push(or(ilike(maintenanceTickets.title, like), ilike(propertyUnits.name, like)));
  }
  const where = scoped(ctx, ...filters);
  const [rows, [total]] = await Promise.all([
    dbx
      .select({
        id: maintenanceTickets.id,
        title: maintenanceTickets.title,
        status: maintenanceTickets.status,
        priority: maintenanceTickets.priority,
        category: maintenanceTickets.category,
        createdAt: maintenanceTickets.createdAt,
        updatedAt: maintenanceTickets.updatedAt,
        unitName: propertyUnits.name,
        propertyName: properties.name,
        raisedByRenter: renterNameSql,
      })
      .from(maintenanceTickets)
      .innerJoin(propertyUnits, eq(propertyUnits.id, maintenanceTickets.unitId))
      .innerJoin(properties, eq(properties.id, maintenanceTickets.propertyId))
      .where(where)
      .orderBy(
        sql`case ${maintenanceTickets.priority} when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end`,
        desc(maintenanceTickets.createdAt),
      )
      .limit(TICKET_PAGE_SIZE)
      .offset((query.page - 1) * TICKET_PAGE_SIZE),
    dbx
      .select({ n: count() })
      .from(maintenanceTickets)
      .innerJoin(propertyUnits, eq(propertyUnits.id, maintenanceTickets.unitId))
      .where(where),
  ]);
  return { rows, total: total?.n ?? 0, page: query.page, pageSize: TICKET_PAGE_SIZE };
}

export async function countActiveTickets(dbx: DbOrTx, ctx: OrgContext) {
  const [r] = await dbx
    .select({ n: count(), urgent: sql<number>`count(*) filter (where ${maintenanceTickets.priority} in ('urgent','high'))::int` })
    .from(maintenanceTickets)
    .where(scoped(ctx, inArray(maintenanceTickets.status, ["open", "in_progress"])));
  return { active: r?.n ?? 0, urgent: r?.urgent ?? 0 };
}

export async function getTicket(dbx: DbOrTx, ctx: OrgContext, ticketId: string) {
  requirePermission(ctx, "maintenance:read");
  const [t] = await dbx
    .select({
      ticket: maintenanceTickets,
      unitName: propertyUnits.name,
      propertyName: properties.name,
      raisedByName: user.name,
      raisedByRenter: renterNameSql,
      tenancyRenter: tenancyRenterSql,
    })
    .from(maintenanceTickets)
    .innerJoin(propertyUnits, eq(propertyUnits.id, maintenanceTickets.unitId))
    .innerJoin(properties, eq(properties.id, maintenanceTickets.propertyId))
    .innerJoin(user, eq(user.id, maintenanceTickets.raisedByUserId))
    .where(scoped(ctx, eq(maintenanceTickets.id, ticketId)))
    .limit(1);
  if (!t) throw new AccessDeniedError("ticket_not_accessible");
  const comments = await threadOf(dbx, ctx.organizationId, ticketId, { includeInternal: true });
  return { ...t, comments };
}

async function threadOf(dbx: DbOrTx, organizationId: string, ticketId: string, opts: { includeInternal: boolean }) {
  return dbx
    .select({
      id: maintenanceComments.id,
      kind: maintenanceComments.kind,
      body: maintenanceComments.body,
      fromStatus: maintenanceComments.fromStatus,
      toStatus: maintenanceComments.toStatus,
      internal: maintenanceComments.internal,
      createdAt: maintenanceComments.createdAt,
      authorName: sql<string | null>`coalesce((select r.full_name from renters r where r.id = ${maintenanceComments.authorRenterId}), ${user.name})`,
      byRenter: sql<boolean>`${maintenanceComments.authorRenterId} is not null`,
    })
    .from(maintenanceComments)
    .leftJoin(user, eq(user.id, maintenanceComments.authorUserId))
    .where(
      and(
        eq(maintenanceComments.organizationId, organizationId),
        eq(maintenanceComments.ticketId, ticketId),
        opts.includeInternal ? undefined : eq(maintenanceComments.internal, false),
      ),
    )
    .orderBy(asc(maintenanceComments.createdAt));
}

/** Staff raise a ticket for a unit. It's tied to the unit's current tenancy, if any, so the renter sees it. */
export async function createTicket(dbx: Database, ctx: OrgContext, input: CreateTicketData, meta: Meta = {}) {
  requirePermission(ctx, "maintenance:create");
  return orgTx(dbx, ctx, async (tx) => {
    const [unit] = await tx
      .select({ id: propertyUnits.id, propertyId: propertyUnits.propertyId })
      .from(propertyUnits)
      .where(and(eq(propertyUnits.organizationId, ctx.organizationId), eq(propertyUnits.id, input.unitId), propertyScopeCondition(ctx, propertyUnits.propertyId)))
      .limit(1);
    if (!unit) throw new AccessDeniedError("unit_not_accessible");
    const [current] = await tx
      .select({ id: tenancies.id })
      .from(tenancies)
      .where(and(eq(tenancies.organizationId, ctx.organizationId), eq(tenancies.unitId, unit.id), inArray(tenancies.status, ["active", "notice_given"])))
      .limit(1);
    const [t] = await tx
      .insert(maintenanceTickets)
      .values({
        organizationId: ctx.organizationId,
        propertyId: unit.propertyId,
        unitId: unit.id,
        tenancyId: current?.id ?? null,
        title: input.title,
        description: input.description ?? null,
        category: input.category,
        priority: input.priority,
        raisedByUserId: ctx.userId,
      })
      .returning({ id: maintenanceTickets.id });
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "maintenance.created",
      entityType: "maintenance_ticket",
      entityId: t!.id,
      metadata: { priority: input.priority, category: input.category },
      ...meta,
    });
    return { ticketId: t!.id };
  });
}

async function lockTicket(tx: DbOrTx, ctx: OrgContext, ticketId: string) {
  const [t] = await tx.select().from(maintenanceTickets).where(scoped(ctx, eq(maintenanceTickets.id, ticketId))).for("update");
  if (!t) throw new AccessDeniedError("ticket_not_accessible");
  return t;
}

/** Change status and/or priority, with an optional note to the renter. */
export async function updateTicket(
  dbx: Database,
  ctx: OrgContext,
  input: { ticketId: string; status?: MaintenanceStatus; priority?: "low" | "normal" | "high" | "urgent"; note?: string },
  meta: Meta = {},
) {
  requirePermission(ctx, "maintenance:update");
  const emailIds = await orgTx(dbx, ctx, async (tx) => {
    const t = await lockTicket(tx, ctx, input.ticketId);
    const changes: Partial<typeof maintenanceTickets.$inferInsert> = {};
    const statusChanged = input.status && input.status !== t.status;
    if (statusChanged) {
      if (!NEXT_STATUSES[t.status].includes(input.status!)) {
        throw new DomainError(`A ${STATUS_LABELS[t.status].toLowerCase()} request can't be moved to ${STATUS_LABELS[input.status!].toLowerCase()}.`);
      }
      const now = new Date();
      changes.status = input.status;
      if (input.status === "resolved") changes.resolvedAt = now;
      if (input.status === "closed") {
        changes.closedAt = now;
        changes.resolvedAt = t.resolvedAt ?? now;
      }
      if (input.status === "open" || input.status === "in_progress") {
        changes.resolvedAt = null;
        changes.closedAt = null;
      }
    }
    if (input.priority && input.priority !== t.priority) changes.priority = input.priority;
    if (!Object.keys(changes).length && !input.note) throw new DomainError("Nothing to change.");
    if (Object.keys(changes).length) await tx.update(maintenanceTickets).set(changes).where(eq(maintenanceTickets.id, t.id));
    if (statusChanged) {
      await tx.insert(maintenanceComments).values({
        organizationId: ctx.organizationId,
        ticketId: t.id,
        kind: "status_change",
        fromStatus: t.status,
        toStatus: input.status,
        body: input.note ?? null,
        authorUserId: ctx.userId,
      });
    } else if (input.note) {
      await tx.insert(maintenanceComments).values({ organizationId: ctx.organizationId, ticketId: t.id, body: input.note, authorUserId: ctx.userId });
    }
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "maintenance.updated",
      entityType: "maintenance_ticket",
      entityId: t.id,
      metadata: { from: t.status, to: changes.status ?? t.status, priority: changes.priority ?? t.priority },
      ...meta,
    });
    if (!t.tenancyId || (!statusChanged && !input.note)) return [];
    const title = statusChanged ? `Repair request ${STATUS_LABELS[input.status!].toLowerCase()}: ${t.title}` : `New reply on: ${t.title}`;
    const body = input.note ?? (statusChanged ? `Status changed to ${STATUS_LABELS[input.status!]}.` : "");
    const res = await notifyRenters(tx, {
      organizationId: ctx.organizationId,
      tenancyId: t.tenancyId,
      ticketId: t.id,
      kind: "maintenance_updated",
      title,
      body,
      portalLink: `/portal/maintenance/${t.id}`,
      key: `ticket:${t.id}:${Date.now()}`,
      createdByUserId: ctx.userId,
    });
    return res.emailIds;
  });
  await deliverEmails(dbx, { ids: emailIds });
}

/** Staff reply. Internal notes are never shown to or sent to the renter. */
export async function addStaffComment(dbx: Database, ctx: OrgContext, input: { ticketId: string; body: string; internal: boolean }, meta: Meta = {}) {
  requirePermission(ctx, "maintenance:update");
  await orgTx(dbx, ctx, async (tx) => {
    const t = await lockTicket(tx, ctx, input.ticketId);
    await tx.insert(maintenanceComments).values({ organizationId: ctx.organizationId, ticketId: t.id, body: input.body, internal: input.internal, authorUserId: ctx.userId });
    await tx.update(maintenanceTickets).set({ updatedAt: new Date() }).where(eq(maintenanceTickets.id, t.id));
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: input.internal ? "maintenance.note_added" : "maintenance.reply_added",
      entityType: "maintenance_ticket",
      entityId: t.id,
      ...meta,
    });
    if (!input.internal && t.tenancyId) {
      await notifyRenters(tx, {
        organizationId: ctx.organizationId,
        tenancyId: t.tenancyId,
        ticketId: t.id,
        kind: "maintenance_updated",
        title: `New reply on: ${t.title}`,
        body: input.body.slice(0, 300),
        portalLink: `/portal/maintenance/${t.id}`,
        key: `ticket-reply:${t.id}:${Date.now()}`,
        createdByUserId: ctx.userId,
      });
    }
  });
}

/* ------------------------------------------------------------------ */
/* Renter portal                                                       */
/* ------------------------------------------------------------------ */

const renterTicketScope = (ctx: RenterContext) => renterTenancyCondition(ctx, maintenanceTickets.tenancyId, maintenanceTickets.organizationId);

export async function listMyTickets(dbx: DbOrTx, ctx: RenterContext) {
  return dbx
    .select({
      id: maintenanceTickets.id,
      title: maintenanceTickets.title,
      status: maintenanceTickets.status,
      category: maintenanceTickets.category,
      createdAt: maintenanceTickets.createdAt,
      updatedAt: maintenanceTickets.updatedAt,
      unitName: propertyUnits.name,
      propertyName: properties.name,
    })
    .from(maintenanceTickets)
    .innerJoin(propertyUnits, eq(propertyUnits.id, maintenanceTickets.unitId))
    .innerJoin(properties, eq(properties.id, maintenanceTickets.propertyId))
    .where(renterTicketScope(ctx))
    .orderBy(sql`case when ${maintenanceTickets.status} in ('open','in_progress') then 0 else 1 end`, desc(maintenanceTickets.updatedAt))
    .limit(100);
}

export async function getMyTicket(dbx: DbOrTx, ctx: RenterContext, ticketId: string) {
  const [t] = await dbx
    .select({ ticket: maintenanceTickets, unitName: propertyUnits.name, propertyName: properties.name })
    .from(maintenanceTickets)
    .innerJoin(propertyUnits, eq(propertyUnits.id, maintenanceTickets.unitId))
    .innerJoin(properties, eq(properties.id, maintenanceTickets.propertyId))
    .where(and(eq(maintenanceTickets.id, ticketId), renterTicketScope(ctx)))
    .limit(1);
  if (!t) throw new AccessDeniedError("ticket_not_accessible");
  const comments = await threadOf(dbx, t.ticket.organizationId, ticketId, { includeInternal: false });
  return { ...t, comments };
}

/** A renter raises a request for one of their current homes; staff are notified in-app. */
export async function raiseTicket(dbx: Database, ctx: RenterContext, input: RaiseTicketData, meta: Meta = {}) {
  return dbx.transaction(async (tx) => {
    const [tn] = await tx
      .select({ id: tenancies.id, organizationId: tenancies.organizationId, propertyId: tenancies.propertyId, unitId: tenancies.unitId, status: tenancies.status })
      .from(tenancies)
      .where(and(eq(tenancies.id, input.tenancyId), renterTenancyCondition(ctx, tenancies.id, tenancies.organizationId)))
      .limit(1);
    if (!tn) throw new AccessDeniedError("tenancy_not_accessible");
    if (tn.status !== "active" && tn.status !== "notice_given") throw new DomainError("Requests can be raised for your current home only.");
    const link = linkFor(ctx, tn.organizationId);
    const [open] = await tx
      .select({ n: count() })
      .from(maintenanceTickets)
      .where(and(eq(maintenanceTickets.organizationId, tn.organizationId), eq(maintenanceTickets.tenancyId, tn.id), inArray(maintenanceTickets.status, ["open", "in_progress"])));
    if ((open?.n ?? 0) >= 20) throw new DomainError("You have many open requests. Please wait for some to be resolved.");
    const [t] = await tx
      .insert(maintenanceTickets)
      .values({
        organizationId: tn.organizationId,
        propertyId: tn.propertyId,
        unitId: tn.unitId,
        tenancyId: tn.id,
        title: input.title,
        description: input.description ?? null,
        category: input.category,
        raisedByUserId: ctx.userId,
        raisedByRenterId: link.renterId,
      })
      .returning({ id: maintenanceTickets.id });
    await writeAudit(tx, {
      organizationId: tn.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "maintenance.raised_by_renter",
      entityType: "maintenance_ticket",
      entityId: t!.id,
      metadata: { category: input.category },
      ...meta,
    });
    await notifyStaff(tx, {
      organizationId: tn.organizationId,
      propertyId: tn.propertyId,
      tenancyId: tn.id,
      ticketId: t!.id,
      permission: "maintenance:update",
      kind: "maintenance_raised",
      title: `New repair request from ${link.renterName}`,
      body: input.title,
      link: `/maintenance/${t!.id}`,
      key: `ticket-raised:${t!.id}`,
      createdByUserId: ctx.userId,
    });
    return { ticketId: t!.id };
  });
}

export async function commentOnMyTicket(dbx: Database, ctx: RenterContext, input: { ticketId: string; body: string }, meta: Meta = {}) {
  await dbx.transaction(async (tx) => {
    const [t] = await tx
      .select()
      .from(maintenanceTickets)
      .where(and(eq(maintenanceTickets.id, input.ticketId), renterTicketScope(ctx)))
      .for("update");
    if (!t) throw new AccessDeniedError("ticket_not_accessible");
    if (t.status === "closed") throw new DomainError("This request is closed. Raise a new one if the problem is back.");
    const link = linkFor(ctx, t.organizationId);
    await tx.insert(maintenanceComments).values({ organizationId: t.organizationId, ticketId: t.id, body: input.body, authorUserId: ctx.userId, authorRenterId: link.renterId });
    await tx.update(maintenanceTickets).set({ updatedAt: new Date() }).where(eq(maintenanceTickets.id, t.id));
    await writeAudit(tx, {
      organizationId: t.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "maintenance.renter_replied",
      entityType: "maintenance_ticket",
      entityId: t.id,
      ...meta,
    });
    await notifyStaff(tx, {
      organizationId: t.organizationId,
      propertyId: t.propertyId,
      tenancyId: t.tenancyId,
      ticketId: t.id,
      permission: "maintenance:update",
      kind: "maintenance_updated",
      title: `${link.renterName} replied: ${t.title}`,
      body: input.body.slice(0, 300),
      link: `/maintenance/${t.id}`,
      key: `ticket-renter-reply:${t.id}:${Date.now()}`,
      createdByUserId: ctx.userId,
    });
  });
}

/** Unit options for the staff "new request" form. */
export async function listTicketUnitOptions(dbx: DbOrTx, ctx: OrgContext) {
  requirePermission(ctx, "maintenance:create");
  return dbx
    .select({ id: propertyUnits.id, name: propertyUnits.name, propertyName: properties.name })
    .from(propertyUnits)
    .innerJoin(properties, eq(properties.id, propertyUnits.propertyId))
    .where(
      and(
        eq(propertyUnits.organizationId, ctx.organizationId),
        eq(properties.status, "active"),
        sql`${propertyUnits.status} <> 'inactive'`,
        propertyScopeCondition(ctx, propertyUnits.propertyId),
      ),
    )
    .orderBy(asc(properties.name), asc(propertyUnits.name));
}

