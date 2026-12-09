import "server-only";
import { orgTx } from "@/server/db/org-tx";
import { and, asc, count, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import {
  creditTransactions,
  depositTransactions,
  invoiceLineItems,
  paymentAllocations,
  payments,
  properties,
  propertyUnits,
  rentInvoices,
  rentReceipts,
  renters,
  tenancies,
  tenancyRenters,
} from "@/db/schema";
import type { Database, DbOrTx, Transaction } from "@/server/db";
import type { OrgContext } from "@/server/permissions/context";
import { requirePermission } from "@/server/permissions/context";
import { AccessDeniedError } from "@/server/permissions/errors";
import { propertyScopeCondition } from "@/server/permissions/property-scope";
import { writeAudit } from "@/server/audit/audit";
import { DomainError } from "@/server/actions";
import { logger } from "@/server/logger";
import { addDays, todayIST, type BusinessDate } from "@/lib/business-dates";
import { advanceTenancyStatuses, auditInvoicesGenerated } from "@/features/tenancies/service";
import { BILLABLE_STATUSES, applyCredit, generateInvoicesForTenancy, lockInvoices, nextDocumentNumber, statusFor } from "./ledger";
import type { ListInvoicesQuery } from "./validation";

export const INVOICE_PAGE_SIZE = 25;
type Meta = { ipAddress?: string | null; userAgent?: string | null };
type Opts = Meta & { today?: BusinessDate };
const meta = (o: Opts): Meta => ({ ipAddress: o.ipAddress, userAgent: o.userAgent });

function scoped(ctx: OrgContext, ...extra: (SQL | undefined)[]) {
  return and(eq(rentInvoices.organizationId, ctx.organizationId), propertyScopeCondition(ctx, rentInvoices.propertyId), ...extra);
}

const primaryRenterName = sql<string | null>`(
  select r.full_name from tenancy_renters tr join renters r on r.id = tr.renter_id
  where tr.tenancy_id = "rent_invoices"."tenancy_id" and tr.is_primary limit 1)`;

/** SQL twin of isOverdue() in status.ts. */
const overdueSql = (today: BusinessDate) =>
  sql`(${rentInvoices.status} in ('open','partially_paid') and ${rentInvoices.totalPaise} > ${rentInvoices.amountPaidPaise} and ${today}::date > ${rentInvoices.dueDate} + ${rentInvoices.graceDays})`;

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

export async function getAccessibleInvoice(dbx: DbOrTx, ctx: OrgContext, invoiceId: string) {
  requirePermission(ctx, "invoice:read");
  const [row] = await dbx.select().from(rentInvoices).where(scoped(ctx, eq(rentInvoices.id, invoiceId))).limit(1);
  if (!row) throw new AccessDeniedError("invoice_not_accessible");
  return row;
}

export async function listInvoices(dbx: DbOrTx, ctx: OrgContext, query: ListInvoicesQuery, opts: { today?: BusinessDate; tenancyId?: string } = {}) {
  requirePermission(ctx, "invoice:read");
  const today = opts.today ?? todayIST();
  const filters: (SQL | undefined)[] = [];
  if (query.view === "unpaid") filters.push(inArray(rentInvoices.status, ["open", "partially_paid"]));
  if (query.view === "overdue") filters.push(overdueSql(today));
  if (query.view === "paid") filters.push(eq(rentInvoices.status, "paid"));
  if (query.view === "void") filters.push(eq(rentInvoices.status, "void"));
  if (query.propertyId) filters.push(eq(rentInvoices.propertyId, query.propertyId));
  if (opts.tenancyId) filters.push(eq(rentInvoices.tenancyId, opts.tenancyId));
  if (query.q) {
    const like = `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    filters.push(
      or(
        ilike(rentInvoices.number, like),
        ilike(propertyUnits.name, like),
        ilike(properties.name, like),
        sql`exists (select 1 from tenancy_renters tr join renters r on r.id = tr.renter_id where tr.tenancy_id = ${rentInvoices.tenancyId} and (r.full_name ilike ${like} or r.phone_number ilike ${like}))`,
      ),
    );
  }
  const where = scoped(ctx, ...filters);
  const base = () =>
    dbx
      .select({
        id: rentInvoices.id,
        number: rentInvoices.number,
        kind: rentInvoices.kind,
        status: rentInvoices.status,
        tenancyId: rentInvoices.tenancyId,
        periodStart: rentInvoices.periodStart,
        periodEnd: rentInvoices.periodEnd,
        issueDate: rentInvoices.issueDate,
        dueDate: rentInvoices.dueDate,
        graceDays: rentInvoices.graceDays,
        totalPaise: rentInvoices.totalPaise,
        amountPaidPaise: rentInvoices.amountPaidPaise,
        unitName: propertyUnits.name,
        propertyName: properties.name,
        renterName: primaryRenterName,
      })
      .from(rentInvoices)
      .innerJoin(propertyUnits, eq(propertyUnits.id, rentInvoices.unitId))
      .innerJoin(properties, eq(properties.id, rentInvoices.propertyId));
  const offset = (query.page - 1) * INVOICE_PAGE_SIZE;
  const order = query.view === "paid" || query.view === "all" || query.view === "void" ? [desc(rentInvoices.dueDate), desc(rentInvoices.number)] : [asc(rentInvoices.dueDate), asc(rentInvoices.number)];
  const [rows, [totals]] = await Promise.all([
    base()
      .where(where)
      .orderBy(...order)
      .limit(INVOICE_PAGE_SIZE)
      .offset(offset),
    dbx
      .select({ n: count(), balance: sql<string>`coalesce(sum(${rentInvoices.totalPaise} - ${rentInvoices.amountPaidPaise}) filter (where ${rentInvoices.status} <> 'void'), 0)` })
      .from(rentInvoices)
      .innerJoin(propertyUnits, eq(propertyUnits.id, rentInvoices.unitId))
      .innerJoin(properties, eq(properties.id, rentInvoices.propertyId))
      .where(where),
  ]);
  return { rows, total: totals?.n ?? 0, balancePaise: BigInt(totals?.balance ?? "0"), page: query.page, pageSize: INVOICE_PAGE_SIZE };
}

export async function getInvoiceDetail(dbx: DbOrTx, ctx: OrgContext, invoiceId: string) {
  const inv = await getAccessibleInvoice(dbx, ctx, invoiceId);
  const [place, renter, lines, allocations] = await Promise.all([
    dbx
      .select({ unitName: propertyUnits.name, propertyName: properties.name })
      .from(propertyUnits)
      .innerJoin(properties, eq(properties.id, propertyUnits.propertyId))
      .where(and(eq(propertyUnits.organizationId, ctx.organizationId), eq(propertyUnits.id, inv.unitId)))
      .then((r) => r[0]!),
    dbx
      .select({ id: renters.id, fullName: renters.fullName, phoneNumber: renters.phoneNumber })
      .from(tenancyRenters)
      .innerJoin(renters, eq(renters.id, tenancyRenters.renterId))
      .where(and(eq(tenancyRenters.organizationId, ctx.organizationId), eq(tenancyRenters.tenancyId, inv.tenancyId), eq(tenancyRenters.isPrimary, true)))
      .then((r) => r[0] ?? null),
    dbx
      .select({
        id: invoiceLineItems.id,
        kind: invoiceLineItems.kind,
        description: invoiceLineItems.description,
        amountPaise: invoiceLineItems.amountPaise,
        calculation: invoiceLineItems.calculation,
        createdAt: invoiceLineItems.createdAt,
      })
      .from(invoiceLineItems)
      .where(and(eq(invoiceLineItems.organizationId, ctx.organizationId), eq(invoiceLineItems.invoiceId, inv.id)))
      .orderBy(asc(invoiceLineItems.createdAt), asc(invoiceLineItems.id)),
    dbx
      .select({
        id: paymentAllocations.id,
        amountPaise: paymentAllocations.amountPaise,
        createdAt: paymentAllocations.createdAt,
        reversesAllocationId: paymentAllocations.reversesAllocationId,
        paymentId: payments.id,
        paidOn: payments.paidOn,
        method: payments.method,
        reference: payments.reference,
        paymentStatus: payments.status,
        receiptId: rentReceipts.id,
        receiptNumber: rentReceipts.number,
        fromCredit: sql<boolean>`${paymentAllocations.creditTransactionId} is not null`,
      })
      .from(paymentAllocations)
      .leftJoin(payments, eq(payments.id, paymentAllocations.paymentId))
      .leftJoin(rentReceipts, eq(rentReceipts.paymentId, payments.id))
      .where(and(eq(paymentAllocations.organizationId, ctx.organizationId), eq(paymentAllocations.invoiceId, inv.id)))
      .orderBy(asc(paymentAllocations.createdAt)),
  ]);
  return { invoice: inv, place, renter, lines, allocations };
}

/** Money summary for a tenancy page. */
export async function getTenancyAccount(dbx: DbOrTx, ctx: OrgContext, tenancyId: string, opts: { today?: BusinessDate } = {}) {
  requirePermission(ctx, "invoice:read");
  const today = opts.today ?? todayIST();
  const tenancyScope = and(eq(tenancies.organizationId, ctx.organizationId), propertyScopeCondition(ctx, tenancies.propertyId), eq(tenancies.id, tenancyId));
  const [t] = await dbx.select({ id: tenancies.id }).from(tenancies).where(tenancyScope);
  if (!t) throw new AccessDeniedError("tenancy_not_accessible");
  const [[inv], [credit], [deposit]] = await Promise.all([
    dbx
      .select({
        due: sql<string>`coalesce(sum(${rentInvoices.totalPaise} - ${rentInvoices.amountPaidPaise}) filter (where ${rentInvoices.status} in ('open','partially_paid')), 0)`,
        overdue: sql<string>`coalesce(sum(${rentInvoices.totalPaise} - ${rentInvoices.amountPaidPaise}) filter (where ${overdueSql(today)}), 0)`,
        billed: sql<string>`coalesce(sum(${rentInvoices.totalPaise}) filter (where ${rentInvoices.status} <> 'void'), 0)`,
      })
      .from(rentInvoices)
      .where(and(eq(rentInvoices.organizationId, ctx.organizationId), eq(rentInvoices.tenancyId, tenancyId))),
    dbx
      .select({ bal: sql<string>`coalesce(sum(${creditTransactions.amountPaise}), 0)` })
      .from(creditTransactions)
      .where(and(eq(creditTransactions.organizationId, ctx.organizationId), eq(creditTransactions.tenancyId, tenancyId))),
    dbx
      .select({ held: sql<string>`coalesce(sum(${depositTransactions.amountPaise}), 0)` })
      .from(depositTransactions)
      .where(and(eq(depositTransactions.organizationId, ctx.organizationId), eq(depositTransactions.tenancyId, tenancyId))),
  ]);
  return {
    duePaise: BigInt(inv?.due ?? "0"),
    overduePaise: BigInt(inv?.overdue ?? "0"),
    billedPaise: BigInt(inv?.billed ?? "0"),
    creditPaise: BigInt(credit?.bal ?? "0"),
    depositHeldPaise: BigInt(deposit?.held ?? "0"),
  };
}

/** Dashboard money numbers for the current month (IST). */
export async function getBillingOverview(dbx: DbOrTx, ctx: OrgContext, opts: { today?: BusinessDate } = {}) {
  requirePermission(ctx, "invoice:read");
  const today = opts.today ?? todayIST();
  const monthStart = `${today.slice(0, 8)}01`;
  const [[inv], [paid], [dep]] = await Promise.all([
    dbx
      .select({
        outstanding: sql<string>`coalesce(sum(${rentInvoices.totalPaise} - ${rentInvoices.amountPaidPaise}) filter (where ${rentInvoices.status} in ('open','partially_paid')), 0)`,
        overdue: sql<string>`coalesce(sum(${rentInvoices.totalPaise} - ${rentInvoices.amountPaidPaise}) filter (where ${overdueSql(today)}), 0)`,
        overdueCount: sql<number>`count(*) filter (where ${overdueSql(today)})::int`,
        billedThisMonth: sql<string>`coalesce(sum(${rentInvoices.totalPaise}) filter (where ${rentInvoices.status} <> 'void' and ${rentInvoices.dueDate} >= ${monthStart}::date and ${rentInvoices.dueDate} <= ${today}::date + 31 and date_trunc('month', ${rentInvoices.dueDate}) = date_trunc('month', ${today}::date)), 0)`,
      })
      .from(rentInvoices)
      .where(scoped(ctx)),
    dbx
      .select({
        collected: sql<string>`coalesce(sum(${payments.amountPaise}) filter (where ${payments.status} = 'recorded' and ${payments.method} <> 'deposit' and ${payments.paidOn} >= ${monthStart}::date), 0)`,
        paymentCount: sql<number>`count(*)::int`,
      })
      .from(payments)
      .where(and(eq(payments.organizationId, ctx.organizationId), propertyScopeCondition(ctx, payments.propertyId))),
    dbx
      .select({ held: sql<string>`coalesce(sum(${depositTransactions.amountPaise}), 0)` })
      .from(depositTransactions)
      .where(and(eq(depositTransactions.organizationId, ctx.organizationId), propertyScopeCondition(ctx, depositTransactions.propertyId))),
  ]);
  return {
    outstandingPaise: BigInt(inv?.outstanding ?? "0"),
    overduePaise: BigInt(inv?.overdue ?? "0"),
    overdueCount: inv?.overdueCount ?? 0,
    billedThisMonthPaise: BigInt(inv?.billedThisMonth ?? "0"),
    collectedThisMonthPaise: BigInt(paid?.collected ?? "0"),
    paymentCount: paid?.paymentCount ?? 0,
    depositsHeldPaise: BigInt(dep?.held ?? "0"),
  };
}

/* ------------------------------------------------------------------ */
/* Mutations                                                           */
/* ------------------------------------------------------------------ */

async function lockScopedTenancy(tx: Transaction, ctx: OrgContext, tenancyId: string) {
  const [t] = await tx
    .select()
    .from(tenancies)
    .where(and(eq(tenancies.organizationId, ctx.organizationId), propertyScopeCondition(ctx, tenancies.propertyId), eq(tenancies.id, tenancyId)))
    .for("update");
  if (!t) throw new AccessDeniedError("tenancy_not_accessible");
  return t;
}

/** "Create due invoices now" for one tenancy. Same code path as the daily job. */
export async function generateDueInvoices(dbx: Database, ctx: OrgContext, tenancyId: string, opts: Opts = {}) {
  requirePermission(ctx, "invoice:create");
  const today = opts.today ?? todayIST();
  await advanceTenancyStatuses(dbx, { today, organizationId: ctx.organizationId });
  return orgTx(dbx, ctx, async (tx) => {
    const t = await lockScopedTenancy(tx, ctx, tenancyId);
    if (!(BILLABLE_STATUSES as readonly string[]).includes(t.status)) throw new DomainError("Only an upcoming or current tenancy can be invoiced.");
    const created = await generateInvoicesForTenancy(tx, t, { today, userId: ctx.userId });
    if (created.length) await auditInvoicesGenerated(tx, ctx.organizationId, t.id, created, { type: "user", userId: ctx.userId });
    return { created: created.length };
  });
}

/** A one-off charge (electricity, repairs…) on a tenancy. */
export async function createChargeInvoice(
  dbx: Database,
  ctx: OrgContext,
  input: { tenancyId: string; description: string; amount: bigint; dueDate: BusinessDate },
  opts: Opts = {},
) {
  requirePermission(ctx, "invoice:create");
  const today = opts.today ?? todayIST();
  return orgTx(dbx, ctx, async (tx) => {
    const t = await lockScopedTenancy(tx, ctx, input.tenancyId);
    if (!["scheduled", "active", "notice_given", "moved_out"].includes(t.status)) throw new DomainError("Charges can only be added to a started or ended tenancy.");
    if (input.dueDate < today) throw new DomainError("The due date can't be in the past.");
    const number = await nextDocumentNumber(tx, ctx.organizationId, "invoice", today);
    const [inv] = await tx
      .insert(rentInvoices)
      .values({
        organizationId: ctx.organizationId,
        propertyId: t.propertyId,
        unitId: t.unitId,
        tenancyId: t.id,
        number,
        kind: "adhoc",
        status: "open",
        issueDate: today,
        dueDate: input.dueDate,
        graceDays: t.graceDays,
        totalPaise: input.amount,
        createdByUserId: ctx.userId,
      })
      .returning({ id: rentInvoices.id });
    await tx.insert(invoiceLineItems).values({
      organizationId: ctx.organizationId,
      invoiceId: inv!.id,
      kind: "charge",
      description: input.description,
      amountPaise: input.amount,
      createdByUserId: ctx.userId,
    });
    await applyCredit(tx, ctx.organizationId, t.id, ctx.userId);
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "invoice.charge_created",
      entityType: "invoice",
      entityId: inv!.id,
      metadata: { tenancyId: t.id, number, amountPaise: input.amount.toString() },
      ...meta(opts),
    });
    return { invoiceId: inv!.id, number };
  });
}

/** Correct a posted invoice with an adjustment line, never by rewriting it (manifest §5.6). */
export async function adjustInvoice(
  dbx: Database,
  ctx: OrgContext,
  input: { invoiceId: string; direction: "charge" | "credit"; amount: bigint; description: string },
  opts: Opts = {},
) {
  requirePermission(ctx, "invoice:create");
  return orgTx(dbx, ctx, async (tx) => {
    await getAccessibleInvoice(tx, ctx, input.invoiceId);
    const [inv] = await lockInvoices(tx, ctx.organizationId, [input.invoiceId]);
    if (!inv || inv.status === "void") throw new DomainError("A void invoice can't be adjusted.");
    const balance = inv.totalPaise - inv.amountPaidPaise;
    if (input.direction === "credit" && input.amount > balance) {
      throw new DomainError(
        balance === 0n ? "This invoice is fully paid, so it can't be reduced. Reverse a payment first." : "A reduction can't be more than the amount still owed on this invoice.",
      );
    }
    const delta = input.direction === "charge" ? input.amount : -input.amount;
    const total = inv.totalPaise + delta;
    await tx.insert(invoiceLineItems).values({
      organizationId: ctx.organizationId,
      invoiceId: inv.id,
      kind: "adjustment",
      description: input.description,
      amountPaise: delta,
      createdByUserId: ctx.userId,
    });
    await tx
      .update(rentInvoices)
      .set({ totalPaise: total, status: statusFor(total, inv.amountPaidPaise) })
      .where(eq(rentInvoices.id, inv.id));
    if (delta > 0n) await applyCredit(tx, ctx.organizationId, inv.tenancyId, ctx.userId);
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "invoice.adjusted",
      entityType: "invoice",
      entityId: inv.id,
      metadata: { deltaPaise: delta.toString(), reason: input.description },
      ...meta(opts),
    });
  });
}

/** Void an invoice nothing has been paid on. A rent period can then be issued again. */
export async function voidInvoice(dbx: Database, ctx: OrgContext, input: { invoiceId: string; reason: string }, opts: Opts = {}) {
  requirePermission(ctx, "invoice:void");
  return orgTx(dbx, ctx, async (tx) => {
    await getAccessibleInvoice(tx, ctx, input.invoiceId);
    const [inv] = await lockInvoices(tx, ctx.organizationId, [input.invoiceId]);
    if (!inv || inv.status === "void") throw new DomainError("This invoice is already void.");
    if (inv.amountPaidPaise > 0n) throw new DomainError("Money has been applied to this invoice. Reverse those payments before voiding it, or adjust it instead.");
    await tx
      .update(rentInvoices)
      .set({ status: "void", voidedAt: new Date(), voidedByUserId: ctx.userId, voidReason: input.reason })
      .where(eq(rentInvoices.id, inv.id));
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "invoice.voided",
      entityType: "invoice",
      entityId: inv.id,
      metadata: { number: inv.number, reason: input.reason },
      ...meta(opts),
    });
  });
}

/* ------------------------------------------------------------------ */
/* Scheduled job                                                       */
/* ------------------------------------------------------------------ */

/**
 * The daily billing run (Inngest, ~01:00 IST; or `pnpm jobs:daily`). Promotes
 * tenancies that have started, then creates every due invoice. Idempotent:
 * run it as often as you like. One tenancy failing doesn't stop the rest.
 */
export async function runDailyBilling(dbx: Database, opts: { today?: BusinessDate; organizationId?: string } = {}) {
  const today = opts.today ?? todayIST();
  const promoted = await advanceTenancyStatuses(dbx, { today, organizationId: opts.organizationId });
  const candidates = await dbx
    .select({ id: tenancies.id, organizationId: tenancies.organizationId })
    .from(tenancies)
    .where(
      and(
        inArray(tenancies.status, [...BILLABLE_STATUSES]),
        sql`${tenancies.startDate} <= ${addDays(today, 28)}::date`,
        // Suspended organizations are not billed while suspended (ADR-045).
        sql`not exists (select 1 from organization_settings os where os.organization_id = ${tenancies.organizationId} and os.suspended_at is not null)`,
        opts.organizationId ? eq(tenancies.organizationId, opts.organizationId) : undefined,
      ),
    );
  let invoices = 0;
  let failed = 0;
  for (const c of candidates) {
    try {
      invoices += await dbx.transaction(async (tx) => {
        const [t] = await tx
          .select()
          .from(tenancies)
          .where(and(eq(tenancies.organizationId, c.organizationId), eq(tenancies.id, c.id)))
          .for("update");
        if (!t) return 0;
        const created = await generateInvoicesForTenancy(tx, t, { today, userId: null });
        if (created.length) await auditInvoicesGenerated(tx, t.organizationId, t.id, created, { type: "system" });
        return created.length;
      });
    } catch (err) {
      failed += 1;
      logger.error("invoice_generation_failed", { tenancyId: c.id, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return { today, promoted, tenancies: candidates.length, invoices, failed };
}

