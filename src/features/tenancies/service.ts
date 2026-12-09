import "server-only";
import { orgTx } from "@/server/db/org-tx";
import { and, asc, count, desc, eq, ilike, inArray, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { properties, propertyUnits, rentInvoices, renters, tenancies, tenancyEvents, tenancyRenters, tenancyTermsHistory, user } from "@/db/schema";
import type { Database, DbOrTx, Transaction } from "@/server/db";
import type { OrgContext } from "@/server/permissions/context";
import { requirePermission } from "@/server/permissions/context";
import { AccessDeniedError } from "@/server/permissions/errors";
import { propertyScopeCondition } from "@/server/permissions/property-scope";
import { writeAudit } from "@/server/audit/audit";
import { DomainError } from "@/server/actions";
import { isExclusionViolation, isUniqueViolation } from "@/server/db/errors";
import { addDays, daysBetweenInclusive, formatBusinessDate, todayIST, type BusinessDate } from "@/lib/business-dates";
import { getAccessibleUnit } from "@/features/units/service";
import { generateInvoicesForTenancy } from "@/features/invoices/ledger";
import { can } from "@/server/permissions/context";
import { getAccessibleRenter, insertRenter } from "@/features/renters/service";
import { renterInputSchema } from "@/features/renters/validation";
import { CURRENT_STATUSES, DRAFT_STATUSES, HOLDING_STATUSES, PAST_STATUSES, type TenancyStatus } from "./status";
import type { CreateTenancyData, ListTenanciesQuery, RenterChoice, TermsData } from "./validation";

export const TENANCY_PAGE_SIZE = 25;
type Meta = { ipAddress?: string | null; userAgent?: string | null };
/** `today` is injectable so tests can pin the calendar. Defaults to today in India. */
type Opts = Meta & { today?: BusinessDate };

const OVERLAP_MESSAGE = "These dates overlap another tenancy on this unit. Change the dates, or end the other tenancy first.";
const LIVE: TenancyStatus[] = ["draft", "pending_approval", "scheduled", "active", "notice_given"];

function scoped(ctx: OrgContext, ...extra: (SQL | undefined)[]) {
  return and(eq(tenancies.organizationId, ctx.organizationId), propertyScopeCondition(ctx, tenancies.propertyId), ...extra);
}

function meta(opts: Opts): Meta {
  return { ipAddress: opts.ipAddress, userAgent: opts.userAgent };
}

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

/** Loads a tenancy the caller may see, or throws the generic AccessDeniedError. */
export async function getAccessibleTenancy(dbx: DbOrTx, ctx: OrgContext, tenancyId: string) {
  requirePermission(ctx, "tenancy:read");
  const [row] = await dbx.select().from(tenancies).where(scoped(ctx, eq(tenancies.id, tenancyId))).limit(1);
  if (!row) throw new AccessDeniedError("tenancy_not_accessible");
  return row;
}

export async function getTenancyDetail(dbx: DbOrTx, ctx: OrgContext, tenancyId: string) {
  const t = await getAccessibleTenancy(dbx, ctx, tenancyId);
  const [place, people, terms, events] = await Promise.all([
    dbx
      .select({ unitName: propertyUnits.name, unitStatus: propertyUnits.status, propertyName: properties.name, propertyStatus: properties.status })
      .from(propertyUnits)
      .innerJoin(properties, eq(properties.id, propertyUnits.propertyId))
      .where(and(eq(propertyUnits.organizationId, ctx.organizationId), eq(propertyUnits.id, t.unitId)))
      .limit(1),
    dbx
      .select({
        renterId: renters.id,
        fullName: renters.fullName,
        phoneNumber: renters.phoneNumber,
        email: renters.email,
        status: renters.status,
        isPrimary: tenancyRenters.isPrimary,
      })
      .from(tenancyRenters)
      .innerJoin(renters, and(eq(renters.id, tenancyRenters.renterId), eq(renters.organizationId, tenancyRenters.organizationId)))
      .where(and(eq(tenancyRenters.organizationId, ctx.organizationId), eq(tenancyRenters.tenancyId, tenancyId)))
      .orderBy(desc(tenancyRenters.isPrimary), asc(tenancyRenters.createdAt)),
    dbx
      .select()
      .from(tenancyTermsHistory)
      .where(and(eq(tenancyTermsHistory.organizationId, ctx.organizationId), eq(tenancyTermsHistory.tenancyId, tenancyId)))
      .orderBy(asc(tenancyTermsHistory.effectiveFrom)),
    dbx
      .select({ id: tenancyEvents.id, type: tenancyEvents.type, occurredAt: tenancyEvents.occurredAt, data: tenancyEvents.data, actorName: user.name })
      .from(tenancyEvents)
      .leftJoin(user, eq(user.id, tenancyEvents.actorUserId))
      .where(and(eq(tenancyEvents.organizationId, ctx.organizationId), eq(tenancyEvents.tenancyId, tenancyId)))
      .orderBy(desc(tenancyEvents.occurredAt), desc(tenancyEvents.sequence)),
  ]);
  return { tenancy: t, place: place[0]!, renters: people, terms, events };
}

/*
 * Correlated subqueries in a SELECT list name the outer table explicitly:
 * Drizzle renders select-list columns unqualified ("id") in single-table
 * queries, which inside a subquery would bind to the subquery's own table.
 */

/** Rent in force today, from terms history. */
function currentRentSql(today: BusinessDate) {
  return sql<string | null>`(
    select th.rent_paise from tenancy_terms_history th
    where th.tenancy_id = "tenancies"."id"
    order by (th.effective_from <= ${today}::date) desc,
             case when th.effective_from <= ${today}::date then th.effective_from end desc,
             th.effective_from asc
    limit 1)`;
}

const primaryRenterSql = sql<string | null>`(
  select r.full_name from tenancy_renters tr join renters r on r.id = tr.renter_id
  where tr.tenancy_id = "tenancies"."id" and tr.is_primary limit 1)`;

export async function listTenancies(dbx: DbOrTx, ctx: OrgContext, query: ListTenanciesQuery, opts: { today?: BusinessDate } = {}) {
  requirePermission(ctx, "tenancy:read");
  const today = opts.today ?? todayIST();
  const statuses = query.view === "current" ? CURRENT_STATUSES : query.view === "draft" ? DRAFT_STATUSES : PAST_STATUSES;
  const filters: (SQL | undefined)[] = [inArray(tenancies.status, [...statuses])];
  if (query.propertyId) filters.push(eq(tenancies.propertyId, query.propertyId));
  if (query.q) {
    const like = `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const digits = query.q.replace(/\D/g, "");
    filters.push(
      or(
        ilike(propertyUnits.name, like),
        ilike(properties.name, like),
        sql`exists (select 1 from tenancy_renters tr join renters r on r.id = tr.renter_id
          where tr.tenancy_id = ${tenancies.id} and (r.full_name ilike ${like}
          ${digits.length >= 4 ? sql`or r.phone_number like ${`%${digits}%`}` : sql``}))`,
      ),
    );
  }
  const where = scoped(ctx, ...filters);
  const base = () =>
    dbx
      .select({
        id: tenancies.id,
        status: tenancies.status,
        startDate: tenancies.startDate,
        endDate: tenancies.endDate,
        unitId: tenancies.unitId,
        unitName: propertyUnits.name,
        propertyName: properties.name,
        primaryRenter: primaryRenterSql,
        currentRentPaise: currentRentSql(today),
      })
      .from(tenancies)
      .innerJoin(propertyUnits, eq(propertyUnits.id, tenancies.unitId))
      .innerJoin(properties, eq(properties.id, tenancies.propertyId));
  const [rows, [totalRow]] = await Promise.all([
    base()
      .where(where)
      .orderBy(query.view === "past" ? desc(tenancies.startDate) : asc(sql`lower(${properties.name})`), asc(sql`lower(${propertyUnits.name})`), desc(tenancies.startDate))
      .limit(TENANCY_PAGE_SIZE)
      .offset((query.page - 1) * TENANCY_PAGE_SIZE),
    dbx
      .select({ total: count() })
      .from(tenancies)
      .innerJoin(propertyUnits, eq(propertyUnits.id, tenancies.unitId))
      .innerJoin(properties, eq(properties.id, tenancies.propertyId))
      .where(where),
  ]);
  return {
    rows: rows.map((r) => ({ ...r, currentRentPaise: r.currentRentPaise === null ? null : BigInt(r.currentRentPaise) })),
    total: totalRow?.total ?? 0,
    page: query.page,
    pageSize: TENANCY_PAGE_SIZE,
  };
}

/** Tenancies on one unit, newest first (unit detail page). */
export async function listUnitTenancies(dbx: DbOrTx, ctx: OrgContext, unitId: string, opts: { today?: BusinessDate } = {}) {
  requirePermission(ctx, "tenancy:read");
  const today = opts.today ?? todayIST();
  const rows = await dbx
    .select({
      id: tenancies.id,
      status: tenancies.status,
      startDate: tenancies.startDate,
      endDate: tenancies.endDate,
      primaryRenter: primaryRenterSql,
      currentRentPaise: currentRentSql(today),
    })
    .from(tenancies)
    .where(scoped(ctx, eq(tenancies.unitId, unitId)))
    .orderBy(desc(tenancies.startDate));
  return rows.map((r) => ({ ...r, currentRentPaise: r.currentRentPaise === null ? null : BigInt(r.currentRentPaise) }));
}

/** Numbers for the dashboard's "needs attention" card. */
export async function getTenancyOverview(dbx: DbOrTx, ctx: OrgContext, opts: { today?: BusinessDate } = {}) {
  requirePermission(ctx, "tenancy:read");
  const today = opts.today ?? todayIST();
  const soon = addDays(today, 30);
  const [r] = await dbx
    .select({
      current: sql<number>`count(*) filter (where ${tenancies.status} in ('scheduled','active','notice_given'))::int`,
      drafts: sql<number>`count(*) filter (where ${tenancies.status} in ('draft','pending_approval'))::int`,
      movingOutSoon: sql<number>`count(*) filter (where ${tenancies.status} = 'notice_given' and ${tenancies.endDate} <= ${soon}::date)::int`,
      termsEndingSoon: sql<number>`count(*) filter (where ${tenancies.status} in ('scheduled','active') and ${tenancies.endDate} is not null and ${tenancies.endDate} <= ${soon}::date)::int`,
    })
    .from(tenancies)
    .where(scoped(ctx));
  return r ?? { current: 0, drafts: 0, movingOutSoon: 0, termsEndingSoon: 0 };
}

/* ------------------------------------------------------------------ */
/* Internal helpers                                                    */
/* ------------------------------------------------------------------ */

/** Rent for a period already invoiced can't change retroactively; adjust the invoice instead. */
async function refuseIfInvoiced(tx: DbOrTx, organizationId: string, tenancyId: string, effectiveFrom: BusinessDate) {
  const [hit] = await tx
    .select({ number: rentInvoices.number, periodStart: rentInvoices.periodStart })
    .from(rentInvoices)
    .where(
      and(
        eq(rentInvoices.organizationId, organizationId),
        eq(rentInvoices.tenancyId, tenancyId),
        eq(rentInvoices.kind, "rent"),
        ne(rentInvoices.status, "void"),
        sql`${rentInvoices.periodStart} >= ${effectiveFrom}::date`,
      ),
    )
    .orderBy(desc(rentInvoices.periodStart))
    .limit(1);
  if (hit) {
    throw new DomainError(
      `Invoice ${hit.number} already bills the period from ${formatBusinessDate(hit.periodStart!)}. Choose a date after that period, or adjust the invoice.`,
    );
  }
}

export async function auditInvoicesGenerated(
  tx: DbOrTx,
  organizationId: string,
  tenancyId: string,
  created: { id: string; number: string }[],
  actor: { type: "user"; userId: string } | { type: "system" },
) {
  await writeAudit(tx, {
    organizationId,
    actor,
    action: "invoice.generated",
    entityType: "tenancy",
    entityId: tenancyId,
    metadata: { invoiceIds: created.map((c) => c.id), numbers: created.map((c) => c.number) },
  });
}

export async function recordTenancyEvent(tx: DbOrTx, orgId: string, tenancyId: string, type: string, actorUserId: string | null, data: Record<string, unknown> = {}) {
  await tx.insert(tenancyEvents).values({ organizationId: orgId, tenancyId, type, actorUserId, data });
}

/**
 * Makes the unit's status agree with its tenancies (ADR-020):
 * a started tenancy → occupied; only an upcoming one → reserved;
 * none → vacant (if it was occupied or reserved). Maintenance and
 * inactive are left alone when no tenancy holds the unit.
 */
export async function syncUnitOccupancy(tx: DbOrTx, organizationId: string, unitId: string, today: BusinessDate, actorUserId: string | null) {
  const [unit] = await tx
    .select({ status: propertyUnits.status })
    .from(propertyUnits)
    .where(and(eq(propertyUnits.organizationId, organizationId), eq(propertyUnits.id, unitId)))
    .for("update");
  if (!unit) return;
  const [h] = await tx
    .select({
      started: sql<number>`count(*) filter (where ${tenancies.status} in ('active','notice_given') or (${tenancies.status} = 'scheduled' and ${tenancies.startDate} <= ${today}::date))::int`,
      upcoming: sql<number>`count(*) filter (where ${tenancies.status} in ('pending_approval','scheduled'))::int`,
    })
    .from(tenancies)
    .where(and(eq(tenancies.organizationId, organizationId), eq(tenancies.unitId, unitId), inArray(tenancies.status, [...HOLDING_STATUSES])));
  const next =
    (h?.started ?? 0) > 0
      ? "occupied"
      : (h?.upcoming ?? 0) > 0
        ? "reserved"
        : unit.status === "occupied" || unit.status === "reserved"
          ? "vacant"
          : unit.status;
  if (next !== unit.status) {
    await tx
      .update(propertyUnits)
      .set({ status: next, updatedByUserId: actorUserId })
      .where(and(eq(propertyUnits.organizationId, organizationId), eq(propertyUnits.id, unitId)));
  }
}

/** Locks the tenancy row (scoped) and promotes scheduled → active if its start date has come. */
async function lockTenancy(tx: Transaction, ctx: OrgContext, tenancyId: string, today: BusinessDate) {
  const [row] = await tx.select().from(tenancies).where(scoped(ctx, eq(tenancies.id, tenancyId))).for("update");
  if (!row) throw new AccessDeniedError("tenancy_not_accessible");
  if (row.status === "scheduled" && row.startDate <= today) {
    await tx.update(tenancies).set({ status: "active" }).where(eq(tenancies.id, row.id));
    await recordTenancyEvent(tx, row.organizationId, row.id, "started", null, { startDate: row.startDate });
    await syncUnitOccupancy(tx, row.organizationId, row.unitId, today, null);
    return { ...row, status: "active" as const };
  }
  return row;
}

async function resolveRenter(tx: Transaction, ctx: OrgContext, choice: RenterChoice, opts: Opts) {
  if (choice.mode === "existing") {
    const r = await getAccessibleRenter(tx, ctx, choice.renterId);
    if (r.status !== "active") throw new DomainError("This renter is archived. Restore them first.");
    return r.id;
  }
  const data = renterInputSchema.parse({ fullName: choice.fullName, phoneNumber: choice.phoneNumber, email: choice.email ?? "" });
  return insertRenter(tx, ctx, data, meta(opts));
}

function termsRow(input: TermsData) {
  return {
    startDate: input.startDate,
    endDate: input.endDate ?? null,
    billingStartsOn: input.billingStartsOn ?? null,
    billingPeriod: input.billingPeriod,
    firstPeriodRule: input.firstPeriodRule,
    dueDay: input.dueDay,
    graceDays: input.graceDays,
    noticePeriodDays: input.noticePeriodDays,
    depositAgreedPaise: input.deposit ?? 0n,
    escalationPercent: input.escalationPercent ?? null,
    escalationEveryMonths: input.escalationPercent ? (input.escalationEveryMonths ?? null) : null,
    maintenanceArrangement: input.maintenanceArrangement ?? null,
    agreementReference: input.agreementReference ?? null,
    notes: input.notes ?? null,
  };
}

/** Friendly overlap check before the exclusion constraint (which stays the real guarantee). */
async function findOverlap(tx: DbOrTx, organizationId: string, unitId: string, excludeId: string, start: BusinessDate, end: BusinessDate | null) {
  const [hit] = await tx
    .select({ startDate: tenancies.startDate, endDate: tenancies.endDate })
    .from(tenancies)
    .where(
      and(
        eq(tenancies.organizationId, organizationId),
        eq(tenancies.unitId, unitId),
        ne(tenancies.id, excludeId),
        inArray(tenancies.status, [...HOLDING_STATUSES]),
        sql`daterange(${tenancies.startDate}, ${tenancies.endDate}, '[]') && daterange(${start}::date, ${end}::date, '[]')`,
      ),
    )
    .limit(1);
  return hit ?? null;
}

function overlapError(hit: { startDate: string; endDate: string | null }) {
  return new DomainError(
    `These dates overlap another tenancy on this unit (${formatBusinessDate(hit.startDate)} – ${hit.endDate ? formatBusinessDate(hit.endDate) : "no end date"}). Change the dates, or end that tenancy first.`,
    "TENANCY_OVERLAP",
  );
}

/** Runs `fn` and turns the exclusion-constraint violation into a clear message. */
async function guardOverlap<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (isExclusionViolation(err, "tenancies_no_overlap_excl")) throw new DomainError(OVERLAP_MESSAGE, "TENANCY_OVERLAP");
    throw err;
  }
}

async function activateInTx(tx: Transaction, ctx: OrgContext, tenancyId: string, opts: Opts) {
  requirePermission(ctx, "tenancy:activate");
  const today = opts.today ?? todayIST();
  const t = await lockTenancy(tx, ctx, tenancyId, today);
  if (t.status !== "draft" && t.status !== "pending_approval") throw new DomainError("Only a draft tenancy can be activated.");

  // Lock the unit: activations on one unit run one at a time.
  const [unit] = await tx
    .select({ status: propertyUnits.status, propertyStatus: properties.status })
    .from(propertyUnits)
    .innerJoin(properties, eq(properties.id, propertyUnits.propertyId))
    .where(and(eq(propertyUnits.organizationId, ctx.organizationId), eq(propertyUnits.id, t.unitId)))
    .for("update", { of: propertyUnits });
  if (!unit) throw new AccessDeniedError("unit_not_accessible");
  if (unit.propertyStatus === "archived") throw new DomainError("This property is archived. Restore it before starting a tenancy.");
  if (unit.status === "inactive") throw new DomainError("This unit is inactive. Change its status before starting a tenancy.");

  const people = await tx
    .select({ status: renters.status, isPrimary: tenancyRenters.isPrimary })
    .from(tenancyRenters)
    .innerJoin(renters, eq(renters.id, tenancyRenters.renterId))
    .where(and(eq(tenancyRenters.organizationId, ctx.organizationId), eq(tenancyRenters.tenancyId, tenancyId)));
  if (!people.some((p) => p.isPrimary)) throw new DomainError("Add the main renter before activating.");
  if (people.some((p) => p.status !== "active")) throw new DomainError("A renter on this tenancy is archived. Restore or remove them first.");

  const hit = await findOverlap(tx, ctx.organizationId, t.unitId, t.id, t.startDate, t.endDate);
  if (hit) throw overlapError(hit);

  const status = t.startDate <= today ? "active" : "scheduled";
  await guardOverlap(() =>
    tx.update(tenancies).set({ status, activatedAt: new Date(), activatedByUserId: ctx.userId, updatedByUserId: ctx.userId }).where(eq(tenancies.id, t.id)),
  );
  await recordTenancyEvent(tx, ctx.organizationId, t.id, "activated", ctx.userId, { status });
  await syncUnitOccupancy(tx, ctx.organizationId, t.unitId, today, ctx.userId);
  // Bill straight away: the first invoice exists as soon as the tenancy does (M4).
  if (can(ctx, "invoice:create")) {
    const created = await generateInvoicesForTenancy(tx, { ...t, status }, { today, userId: ctx.userId });
    if (created.length) await auditInvoicesGenerated(tx, ctx.organizationId, t.id, created, { type: "user", userId: ctx.userId });
  }
  await writeAudit(tx, {
    organizationId: ctx.organizationId,
    actor: { type: "user", userId: ctx.userId },
    action: "tenancy.activated",
    entityType: "tenancy",
    entityId: t.id,
    metadata: { status, unitId: t.unitId },
    ...meta(opts),
  });
  return status;
}

/* ------------------------------------------------------------------ */
/* Mutations                                                           */
/* ------------------------------------------------------------------ */

/** Manifest §11.2: create (draft) and optionally activate in one step. */
export async function createTenancy(dbx: Database, ctx: OrgContext, input: CreateTenancyData, opts: Opts = {}) {
  requirePermission(ctx, "tenancy:create");
  if (input.activate) requirePermission(ctx, "tenancy:activate");
  return guardOverlap(() =>
    orgTx(dbx, ctx, async (tx) => {
      const { unit, property } = await getAccessibleUnit(tx, ctx, input.unitId);
      if (property.status === "archived") throw new DomainError("This property is archived. Restore it before adding a tenancy.");
      if (unit.status === "inactive") throw new DomainError("This unit is inactive. Change its status before adding a tenancy.");
      const renterId = await resolveRenter(tx, ctx, input.renter, opts);

      const [created] = await tx
        .insert(tenancies)
        .values({
          ...termsRow(input),
          organizationId: ctx.organizationId,
          propertyId: property.id,
          unitId: unit.id,
          status: "draft",
          createdByUserId: ctx.userId,
          updatedByUserId: ctx.userId,
        })
        .returning({ id: tenancies.id });
      const tenancyId = created!.id;
      await tx.insert(tenancyRenters).values({ organizationId: ctx.organizationId, tenancyId, renterId, isPrimary: true, createdByUserId: ctx.userId });
      await tx.insert(tenancyTermsHistory).values({
        organizationId: ctx.organizationId,
        tenancyId,
        effectiveFrom: input.startDate,
        rentPaise: input.rent,
        maintenanceChargePaise: input.maintenanceCharge ?? 0n,
        reason: "initial",
        createdByUserId: ctx.userId,
      });
      await recordTenancyEvent(tx, ctx.organizationId, tenancyId, "created", ctx.userId);
      await writeAudit(tx, {
        organizationId: ctx.organizationId,
        actor: { type: "user", userId: ctx.userId },
        action: "tenancy.created",
        entityType: "tenancy",
        entityId: tenancyId,
        metadata: { unitId: unit.id, renterId, startDate: input.startDate, endDate: input.endDate ?? null },
        ...meta(opts),
      });
      const status = input.activate ? await activateInTx(tx, ctx, tenancyId, opts) : "draft";
      return { tenancyId, status };
    }),
  );
}

export async function activateTenancy(dbx: Database, ctx: OrgContext, tenancyId: string, opts: Opts = {}) {
  return guardOverlap(() => orgTx(dbx, ctx, (tx) => activateInTx(tx, ctx, tenancyId, opts)));
}

/** Drafts can change everything except unit and renters (which have their own actions). */
export async function updateDraft(dbx: Database, ctx: OrgContext, tenancyId: string, input: TermsData, opts: Opts = {}) {
  requirePermission(ctx, "tenancy:update");
  await orgTx(dbx, ctx, async (tx) => {
    const t = await lockTenancy(tx, ctx, tenancyId, opts.today ?? todayIST());
    if (t.status !== "draft" && t.status !== "pending_approval") throw new DomainError("Only a draft can be fully edited. Use renew or change rent instead.");
    await tx.update(tenancies).set({ ...termsRow(input), updatedByUserId: ctx.userId }).where(eq(tenancies.id, t.id));
    // A draft has exactly one (initial) terms row; replace it (the trigger allows this only for drafts).
    await tx.delete(tenancyTermsHistory).where(and(eq(tenancyTermsHistory.organizationId, ctx.organizationId), eq(tenancyTermsHistory.tenancyId, t.id)));
    await tx.insert(tenancyTermsHistory).values({
      organizationId: ctx.organizationId,
      tenancyId: t.id,
      effectiveFrom: input.startDate,
      rentPaise: input.rent,
      maintenanceChargePaise: input.maintenanceCharge ?? 0n,
      reason: "initial",
      createdByUserId: ctx.userId,
    });
    await recordTenancyEvent(tx, ctx.organizationId, t.id, "draft_updated", ctx.userId);
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "tenancy.draft_updated",
      entityType: "tenancy",
      entityId: t.id,
      ...meta(opts),
    });
  });
}

type DetailsData = Pick<
  TermsData,
  "dueDay" | "graceDays" | "noticePeriodDays" | "escalationPercent" | "escalationEveryMonths" | "maintenanceArrangement" | "agreementReference" | "notes"
>;

/** Non-financial details on a live tenancy. Dates and rent change only through notice / renew / revise. */
export async function updateTenancyDetails(dbx: Database, ctx: OrgContext, tenancyId: string, input: DetailsData, opts: Opts = {}) {
  requirePermission(ctx, "tenancy:update");
  await orgTx(dbx, ctx, async (tx) => {
    const t = await lockTenancy(tx, ctx, tenancyId, opts.today ?? todayIST());
    if (!LIVE.includes(t.status)) throw new DomainError("This tenancy is closed and can't be edited.");
    const row = {
      dueDay: input.dueDay,
      graceDays: input.graceDays,
      noticePeriodDays: input.noticePeriodDays,
      escalationPercent: input.escalationPercent ?? null,
      escalationEveryMonths: input.escalationPercent ? (input.escalationEveryMonths ?? null) : null,
      maintenanceArrangement: input.maintenanceArrangement ?? null,
      agreementReference: input.agreementReference ?? null,
      notes: input.notes ?? null,
    };
    const changed = Object.entries(row)
      .filter(([k, v]) => JSON.stringify((t as Record<string, unknown>)[k]) !== JSON.stringify(v))
      .map(([k]) => k);
    if (changed.length === 0) return;
    await tx.update(tenancies).set({ ...row, updatedByUserId: ctx.userId }).where(eq(tenancies.id, t.id));
    await recordTenancyEvent(tx, ctx.organizationId, t.id, "details_updated", ctx.userId, { changedFields: changed });
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "tenancy.details_updated",
      entityType: "tenancy",
      entityId: t.id,
      metadata: { changedFields: changed },
      ...meta(opts),
    });
  });
}

/** Records notice. The move-out date becomes the end date; the old end is kept for withdrawal. */
export async function giveNotice(
  dbx: Database,
  ctx: OrgContext,
  input: { tenancyId: string; noticeGivenOn: BusinessDate; moveOutDate: BusinessDate; givenBy: "landlord" | "renter" },
  opts: Opts = {},
) {
  requirePermission(ctx, "tenancy:move_out");
  const today = opts.today ?? todayIST();
  await orgTx(dbx, ctx, async (tx) => {
    const t = await lockTenancy(tx, ctx, input.tenancyId, today);
    if (t.status === "notice_given") throw new DomainError("Notice is already recorded for this tenancy.");
    if (t.status === "scheduled") throw new DomainError("This tenancy hasn't started yet. Cancel it instead of recording notice.");
    if (t.status !== "active") throw new DomainError("Notice can only be recorded on an active tenancy.");
    if (input.noticeGivenOn > today) throw new DomainError("The notice date can't be in the future.");
    if (input.noticeGivenOn < t.startDate) throw new DomainError("The notice date can't be before the tenancy started.");
    if (input.moveOutDate < t.startDate) throw new DomainError("Move-out can't be before the tenancy started.");
    if (t.endDate && input.moveOutDate > t.endDate) {
      throw new DomainError(`Move-out can't be after the current end date (${formatBusinessDate(t.endDate)}). Renew first if the renter is staying longer.`);
    }
    const noticeDays = daysBetweenInclusive(input.noticeGivenOn, input.moveOutDate) - 1;
    await tx
      .update(tenancies)
      .set({
        status: "notice_given",
        noticeGivenOn: input.noticeGivenOn,
        noticeGivenBy: input.givenBy,
        endDateBeforeNotice: t.endDate,
        endDate: input.moveOutDate,
        updatedByUserId: ctx.userId,
      })
      .where(eq(tenancies.id, t.id));
    const data = { noticeGivenOn: input.noticeGivenOn, moveOutDate: input.moveOutDate, givenBy: input.givenBy, shortNotice: noticeDays < t.noticePeriodDays };
    await recordTenancyEvent(tx, ctx.organizationId, t.id, "notice_given", ctx.userId, data);
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "tenancy.notice_given",
      entityType: "tenancy",
      entityId: t.id,
      metadata: data,
      ...meta(opts),
    });
  });
}

export async function withdrawNotice(dbx: Database, ctx: OrgContext, tenancyId: string, opts: Opts = {}) {
  requirePermission(ctx, "tenancy:move_out");
  await guardOverlap(() =>
    orgTx(dbx, ctx, async (tx) => {
      const t = await lockTenancy(tx, ctx, tenancyId, opts.today ?? todayIST());
      if (t.status !== "notice_given") throw new DomainError("There is no notice to withdraw.");
      const hit = await findOverlap(tx, ctx.organizationId, t.unitId, t.id, t.startDate, t.endDateBeforeNotice);
      if (hit) {
        throw new DomainError(
          `Another tenancy is booked on this unit from ${formatBusinessDate(hit.startDate)}. Cancel or change it before withdrawing this notice.`,
          "TENANCY_OVERLAP",
        );
      }
      await tx
        .update(tenancies)
        .set({ status: "active", endDate: t.endDateBeforeNotice, endDateBeforeNotice: null, noticeGivenOn: null, noticeGivenBy: null, updatedByUserId: ctx.userId })
        .where(eq(tenancies.id, t.id));
      await recordTenancyEvent(tx, ctx.organizationId, t.id, "notice_withdrawn", ctx.userId, { restoredEndDate: t.endDateBeforeNotice });
      await writeAudit(tx, {
        organizationId: ctx.organizationId,
        actor: { type: "user", userId: ctx.userId },
        action: "tenancy.notice_withdrawn",
        entityType: "tenancy",
        entityId: t.id,
        ...meta(opts),
      });
    }),
  );
}

async function latestTerms(tx: DbOrTx, organizationId: string, tenancyId: string) {
  const [row] = await tx
    .select()
    .from(tenancyTermsHistory)
    .where(and(eq(tenancyTermsHistory.organizationId, organizationId), eq(tenancyTermsHistory.tenancyId, tenancyId)))
    .orderBy(desc(tenancyTermsHistory.effectiveFrom))
    .limit(1);
  return row!;
}

async function appendTerms(
  tx: Transaction,
  ctx: OrgContext,
  t: { id: string; startDate: string; endDate: string | null },
  terms: { effectiveFrom: BusinessDate; rent: bigint; maintenanceCharge?: bigint; reason: "renewal" | "revision"; note?: string },
) {
  const last = await latestTerms(tx, ctx.organizationId, t.id);
  if (terms.effectiveFrom <= last.effectiveFrom) {
    throw new DomainError(`The new rent must start after ${formatBusinessDate(last.effectiveFrom)}, when the current terms began. Past terms can't be changed.`);
  }
  if (terms.effectiveFrom < t.startDate) throw new DomainError("The new rent can't start before the tenancy.");
  if (t.endDate && terms.effectiveFrom > t.endDate) throw new DomainError("The new rent must start before the tenancy ends.");
  try {
    await tx.insert(tenancyTermsHistory).values({
      organizationId: ctx.organizationId,
      tenancyId: t.id,
      effectiveFrom: terms.effectiveFrom,
      rentPaise: terms.rent,
      maintenanceChargePaise: terms.maintenanceCharge ?? last.maintenanceChargePaise,
      reason: terms.reason,
      note: terms.note ?? null,
      createdByUserId: ctx.userId,
    });
  } catch (err) {
    if (isUniqueViolation(err, "tenancy_terms_tenancy_effective_uidx")) throw new DomainError("Terms already start on that date.");
    throw err;
  }
  return { previousRentPaise: last.rentPaise };
}

/**
 * Renewal (manifest §5.5): extend the end date (or switch to month-to-month)
 * and optionally set new rent from a date. Prior terms are preserved.
 */
export async function renewTenancy(
  dbx: Database,
  ctx: OrgContext,
  input: { tenancyId: string; newEndDate?: BusinessDate; newRent?: bigint; newMaintenanceCharge?: bigint; effectiveFrom?: BusinessDate; note?: string },
  opts: Opts = {},
) {
  requirePermission(ctx, "tenancy:update");
  const today = opts.today ?? todayIST();
  await guardOverlap(() =>
    orgTx(dbx, ctx, async (tx) => {
      const t = await lockTenancy(tx, ctx, input.tenancyId, today);
      if (t.status === "notice_given") throw new DomainError("Notice has been given. Withdraw the notice before renewing.");
      if (t.status !== "active" && t.status !== "scheduled") throw new DomainError("Only an active or upcoming tenancy can be renewed.");
      const newEnd = input.newEndDate ?? null;
      if (t.endDate === null && newEnd === null && input.newRent === undefined) {
        throw new DomainError("Enter a new end date or a new rent.");
      }
      if (newEnd && newEnd < today) throw new DomainError("The new end date must be in the future.");
      if (newEnd && t.endDate && newEnd <= t.endDate) throw new DomainError(`The new end date must be after the current one (${formatBusinessDate(t.endDate)}).`);
      if (newEnd && newEnd < t.startDate) throw new DomainError("The new end date can't be before the start date.");

      if (newEnd !== t.endDate) {
        const hit = await findOverlap(tx, ctx.organizationId, t.unitId, t.id, t.startDate, newEnd);
        if (hit) throw overlapError(hit);
        await tx.update(tenancies).set({ endDate: newEnd, updatedByUserId: ctx.userId }).where(eq(tenancies.id, t.id));
      }
      let previousRentPaise: bigint | null = null;
      if (input.newRent !== undefined) {
        const effectiveFrom = input.effectiveFrom ?? (t.endDate ? addDays(t.endDate, 1) : today);
        await refuseIfInvoiced(tx, t.organizationId, t.id, effectiveFrom);
        ({ previousRentPaise } = await appendTerms(tx, ctx, { ...t, endDate: newEnd }, {
          effectiveFrom,
          rent: input.newRent,
          maintenanceCharge: input.newMaintenanceCharge,
          reason: "renewal",
          note: input.note,
        }));
      }
      const data = {
        previousEndDate: t.endDate,
        newEndDate: newEnd,
        newRentPaise: input.newRent?.toString() ?? null,
        previousRentPaise: previousRentPaise?.toString() ?? null,
        note: input.note ?? null,
      };
      await recordTenancyEvent(tx, ctx.organizationId, t.id, "renewed", ctx.userId, data);
      await writeAudit(tx, {
        organizationId: ctx.organizationId,
        actor: { type: "user", userId: ctx.userId },
        action: "tenancy.renewed",
        entityType: "tenancy",
        entityId: t.id,
        metadata: data,
        ...meta(opts),
      });
    }),
  );
}

/** Mid-term rent change, as a new dated terms row (APPROACH §7). */
export async function reviseRent(
  dbx: Database,
  ctx: OrgContext,
  input: { tenancyId: string; effectiveFrom: BusinessDate; rent: bigint; maintenanceCharge?: bigint; note?: string },
  opts: Opts = {},
) {
  requirePermission(ctx, "tenancy:update");
  await orgTx(dbx, ctx, async (tx) => {
    const t = await lockTenancy(tx, ctx, input.tenancyId, opts.today ?? todayIST());
    if (!["scheduled", "active", "notice_given"].includes(t.status)) {
      throw new DomainError(t.status === "draft" ? "Edit the draft to change its rent." : "This tenancy is closed.");
    }
    await refuseIfInvoiced(tx, t.organizationId, t.id, input.effectiveFrom);
    const { previousRentPaise } = await appendTerms(tx, ctx, t, { ...input, reason: "revision" });
    const data = { effectiveFrom: input.effectiveFrom, rentPaise: input.rent.toString(), previousRentPaise: previousRentPaise.toString(), note: input.note ?? null };
    await recordTenancyEvent(tx, ctx.organizationId, t.id, "rent_revised", ctx.userId, data);
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "tenancy.rent_revised",
      entityType: "tenancy",
      entityId: t.id,
      metadata: data,
      ...meta(opts),
    });
  });
}

/** For drafts, and tenancies entered by mistake. History is kept; the unit is released. */
export async function cancelTenancy(dbx: Database, ctx: OrgContext, input: { tenancyId: string; reason: string }, opts: Opts = {}) {
  requirePermission(ctx, "tenancy:activate");
  const today = opts.today ?? todayIST();
  await orgTx(dbx, ctx, async (tx) => {
    const t = await lockTenancy(tx, ctx, input.tenancyId, today);
    if (!LIVE.includes(t.status)) throw new DomainError("This tenancy is already closed.");
    // Once money has moved, a tenancy ends through move-out (ADR-024). Unpaid invoices are voided.
    const [money] = await tx
      .select({
        payments: sql<number>`(select count(*) from payments p where p.tenancy_id = ${t.id} and p.status = 'recorded')::int`,
        deposit: sql<string>`(select coalesce(sum(d.amount_paise), 0) from deposit_transactions d where d.tenancy_id = ${t.id})`,
      })
      .from(sql`(select 1) as one`);
    if ((money?.payments ?? 0) > 0) throw new DomainError("Payments are recorded on this tenancy. Reverse them first, or end it with Move out.");
    if (BigInt(money?.deposit ?? "0") > 0n) throw new DomainError("A deposit is held for this tenancy. Refund it first, or end it with Move out.");
    await tx
      .update(rentInvoices)
      .set({ status: "void", voidedAt: new Date(), voidedByUserId: ctx.userId, voidReason: `Tenancy cancelled: ${input.reason}` })
      .where(and(eq(rentInvoices.organizationId, ctx.organizationId), eq(rentInvoices.tenancyId, t.id), ne(rentInvoices.status, "void")));
    await tx
      .update(tenancies)
      .set({ status: "cancelled", cancelledAt: new Date(), cancelReason: input.reason, updatedByUserId: ctx.userId })
      .where(eq(tenancies.id, t.id));
    await recordTenancyEvent(tx, ctx.organizationId, t.id, "cancelled", ctx.userId, { reason: input.reason, previousStatus: t.status });
    await syncUnitOccupancy(tx, ctx.organizationId, t.unitId, today, ctx.userId);
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "tenancy.cancelled",
      entityType: "tenancy",
      entityId: t.id,
      metadata: { reason: input.reason, previousStatus: t.status },
      ...meta(opts),
    });
  });
}

export async function addCoRenter(dbx: Database, ctx: OrgContext, input: { tenancyId: string; renter: RenterChoice }, opts: Opts = {}) {
  requirePermission(ctx, "tenancy:update");
  await orgTx(dbx, ctx, async (tx) => {
    const t = await lockTenancy(tx, ctx, input.tenancyId, opts.today ?? todayIST());
    if (!LIVE.includes(t.status)) throw new DomainError("This tenancy is closed.");
    const renterId = await resolveRenter(tx, ctx, input.renter, opts);
    try {
      await tx.transaction((sp) =>
        sp.insert(tenancyRenters).values({ organizationId: ctx.organizationId, tenancyId: t.id, renterId, isPrimary: false, createdByUserId: ctx.userId }),
      );
    } catch (err) {
      if (isUniqueViolation(err, "tenancy_renters_tenancy_renter_uidx")) throw new DomainError("This renter is already on the tenancy.");
      throw err;
    }
    await recordTenancyEvent(tx, ctx.organizationId, t.id, "renter_added", ctx.userId, { renterId });
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "tenancy.renter_added",
      entityType: "tenancy",
      entityId: t.id,
      metadata: { renterId },
      ...meta(opts),
    });
  });
}

export async function removeCoRenter(dbx: Database, ctx: OrgContext, input: { tenancyId: string; renterId: string }, opts: Opts = {}) {
  requirePermission(ctx, "tenancy:update");
  await orgTx(dbx, ctx, async (tx) => {
    const t = await lockTenancy(tx, ctx, input.tenancyId, opts.today ?? todayIST());
    if (!LIVE.includes(t.status)) throw new DomainError("This tenancy is closed.");
    const [link] = await tx
      .select()
      .from(tenancyRenters)
      .where(and(eq(tenancyRenters.organizationId, ctx.organizationId), eq(tenancyRenters.tenancyId, t.id), eq(tenancyRenters.renterId, input.renterId)));
    if (!link) throw new AccessDeniedError("renter_not_on_tenancy");
    if (link.isPrimary) throw new DomainError("The main renter can't be removed.");
    await tx.delete(tenancyRenters).where(eq(tenancyRenters.id, link.id));
    await recordTenancyEvent(tx, ctx.organizationId, t.id, "renter_removed", ctx.userId, { renterId: input.renterId });
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "tenancy.renter_removed",
      entityType: "tenancy",
      entityId: t.id,
      metadata: { renterId: input.renterId },
      ...meta(opts),
    });
  });
}

/* ------------------------------------------------------------------ */
/* Scheduled work                                                      */
/* ------------------------------------------------------------------ */

/**
 * Part of the daily billing run (Inngest `daily-billing`, or `pnpm jobs:daily`):
 * upcoming tenancies whose start date has arrived become active, and their
 * units become occupied. Idempotent: running it twice changes nothing more.
 */
export async function advanceTenancyStatuses(dbx: Database, opts: { today?: BusinessDate; organizationId?: string } = {}) {
  const today = opts.today ?? todayIST();
  return dbx.transaction(async (tx) => {
    const started = await tx
      .update(tenancies)
      .set({ status: "active" })
      .where(
        and(
          eq(tenancies.status, "scheduled"),
          lte(tenancies.startDate, today),
          opts.organizationId ? eq(tenancies.organizationId, opts.organizationId) : undefined,
        ),
      )
      .returning({ id: tenancies.id, organizationId: tenancies.organizationId, unitId: tenancies.unitId, startDate: tenancies.startDate });
    for (const t of started) {
      await recordTenancyEvent(tx, t.organizationId, t.id, "started", null, { startDate: t.startDate });
      await syncUnitOccupancy(tx, t.organizationId, t.unitId, today, null);
      await writeAudit(tx, {
        organizationId: t.organizationId,
        actor: { type: "system" },
        action: "tenancy.started",
        entityType: "tenancy",
        entityId: t.id,
      });
    }
    return { started: started.length };
  });
}
