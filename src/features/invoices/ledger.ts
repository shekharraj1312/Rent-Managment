import "server-only";
import { and, asc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import {
  creditTransactions,
  documentCounters,
  invoiceLineItems,
  organizationSettings,
  paymentAllocations,
  rentInvoices,
  tenancies,
  tenancyTermsHistory,
} from "@/db/schema";
import type { Transaction } from "@/server/db";
import { addDays, type BusinessDate } from "@/lib/business-dates";
import { allocateOldestFirst, financialYearLabel, formatDocumentNumber, planPeriods } from "@/lib/billing";

/*
 * Internal money movements shared by invoices, payments, deposits and
 * move-out. Callers own the transaction, the permission check and the
 * audit record; these functions keep the ledgers consistent (the
 * database re-checks every total at commit, migration 0007).
 */

export type InvoiceStatus = "open" | "partially_paid" | "paid";
type TenancyRow = typeof tenancies.$inferSelect;
type InvoiceRow = typeof rentInvoices.$inferSelect;

export function statusFor(total: bigint, paid: bigint): InvoiceStatus {
  return paid === total ? "paid" : paid === 0n ? "open" : "partially_paid";
}

export async function orgBillingSettings(tx: Transaction, organizationId: string) {
  const [s] = await tx
    .select({ fyStart: organizationSettings.financialYearStartMonth, leadDays: organizationSettings.invoiceLeadDays })
    .from(organizationSettings)
    .where(eq(organizationSettings.organizationId, organizationId));
  return { fyStart: s?.fyStart ?? 4, leadDays: s?.leadDays ?? 5 };
}

/** Next number in the organization's sequence for the financial year containing `onDate`. Gap-free within a committed run. */
export async function nextDocumentNumber(tx: Transaction, organizationId: string, type: "invoice" | "receipt", onDate: BusinessDate) {
  const { fyStart } = await orgBillingSettings(tx, organizationId);
  const fy = financialYearLabel(onDate, fyStart);
  const [row] = await tx
    .insert(documentCounters)
    .values({ organizationId, documentType: type, financialYear: fy, lastValue: 1 })
    .onConflictDoUpdate({
      target: [documentCounters.organizationId, documentCounters.documentType, documentCounters.financialYear],
      set: { lastValue: sql`${documentCounters.lastValue} + 1` },
    })
    .returning({ n: documentCounters.lastValue });
  return formatDocumentNumber(type === "invoice" ? "INV" : "RCPT", fy, row!.n);
}

export async function lockInvoices(tx: Transaction, organizationId: string, ids: string[]) {
  if (ids.length === 0) return [];
  return tx
    .select()
    .from(rentInvoices)
    .where(and(eq(rentInvoices.organizationId, organizationId), inArray(rentInvoices.id, ids)))
    .orderBy(asc(rentInvoices.id))
    .for("update");
}

/** Open invoices of a tenancy with something still owed, locked, oldest due first. */
export async function lockOpenInvoices(tx: Transaction, organizationId: string, tenancyId: string) {
  return tx
    .select()
    .from(rentInvoices)
    .where(
      and(
        eq(rentInvoices.organizationId, organizationId),
        eq(rentInvoices.tenancyId, tenancyId),
        inArray(rentInvoices.status, ["open", "partially_paid"]),
        gt(rentInvoices.totalPaise, rentInvoices.amountPaidPaise),
      ),
    )
    .orderBy(asc(rentInvoices.dueDate), asc(rentInvoices.periodStart), asc(rentInvoices.id))
    .for("update");
}

/** Adds (or with a negative amount, takes back) money on a locked invoice and keeps its status in step. */
export async function postAllocation(
  tx: Transaction,
  inv: Pick<InvoiceRow, "id" | "organizationId" | "totalPaise" | "amountPaidPaise">,
  amountPaise: bigint,
  source: { paymentId: string } | { creditTransactionId: string },
  userId: string | null,
  reversesAllocationId: string | null = null,
) {
  const paid = inv.amountPaidPaise + amountPaise;
  await tx.insert(paymentAllocations).values({
    organizationId: inv.organizationId,
    invoiceId: inv.id,
    paymentId: "paymentId" in source ? source.paymentId : null,
    creditTransactionId: "creditTransactionId" in source ? source.creditTransactionId : null,
    amountPaise,
    reversesAllocationId,
    createdByUserId: userId,
  });
  await tx
    .update(rentInvoices)
    .set({ amountPaidPaise: paid, status: statusFor(inv.totalPaise, paid) })
    .where(eq(rentInvoices.id, inv.id));
  inv.amountPaidPaise = paid;
}

export async function creditBalance(tx: Transaction, organizationId: string, tenancyId: string): Promise<bigint> {
  const [r] = await tx
    .select({ bal: sql<string>`coalesce(sum(${creditTransactions.amountPaise}), 0)` })
    .from(creditTransactions)
    .where(and(eq(creditTransactions.organizationId, organizationId), eq(creditTransactions.tenancyId, tenancyId)));
  return BigInt(r?.bal ?? "0");
}

/** Uses the tenancy's credit on its open invoices, oldest first. Caller holds the tenancy lock. */
export async function applyCredit(tx: Transaction, organizationId: string, tenancyId: string, userId: string | null) {
  const balance = await creditBalance(tx, organizationId, tenancyId);
  if (balance <= 0n) return 0n;
  const open = await lockOpenInvoices(tx, organizationId, tenancyId);
  const plan = allocateOldestFirst(
    balance,
    open.map((i) => ({ id: i.id, balancePaise: i.totalPaise - i.amountPaidPaise, dueDate: i.dueDate, periodStart: i.periodStart })),
  );
  let used = 0n;
  for (const a of plan.allocations) {
    const inv = open.find((i) => i.id === a.invoiceId)!;
    const [ct] = await tx
      .insert(creditTransactions)
      .values({ organizationId, tenancyId, kind: "applied", amountPaise: -a.amountPaise, invoiceId: inv.id, createdByUserId: userId })
      .returning({ id: creditTransactions.id });
    await postAllocation(tx, inv, a.amountPaise, { creditTransactionId: ct!.id }, userId);
    used += a.amountPaise;
  }
  return used;
}

export const BILLABLE_STATUSES = ["scheduled", "active", "notice_given"] as const;

/**
 * Creates every invoice the tenancy is due by `upTo` (default: today plus the
 * organization's lead days) that doesn't exist yet. Safe to call any number
 * of times: the caller holds the tenancy row lock, existing periods are
 * skipped, and the partial unique index refuses a duplicate regardless.
 */
export async function generateInvoicesForTenancy(
  tx: Transaction,
  t: TenancyRow,
  opts: { today: BusinessDate; userId: string | null; upTo?: BusinessDate; endDateOverride?: BusinessDate },
) {
  if (!(BILLABLE_STATUSES as readonly string[]).includes(t.status)) return [];
  const { leadDays } = await orgBillingSettings(tx, t.organizationId);
  const upTo = opts.upTo ?? addDays(opts.today, leadDays);
  const terms = await tx
    .select({ effectiveFrom: tenancyTermsHistory.effectiveFrom, rentPaise: tenancyTermsHistory.rentPaise, maintenanceChargePaise: tenancyTermsHistory.maintenanceChargePaise })
    .from(tenancyTermsHistory)
    .where(and(eq(tenancyTermsHistory.organizationId, t.organizationId), eq(tenancyTermsHistory.tenancyId, t.id)));
  const planned = planPeriods(
    {
      startDate: t.startDate,
      endDate: opts.endDateOverride ?? t.endDate,
      billingStartsOn: t.billingStartsOn,
      billingPeriod: t.billingPeriod,
      firstPeriodRule: t.firstPeriodRule,
      dueDay: t.dueDay,
    },
    terms,
    upTo,
  );
  if (planned.length === 0) return [];
  const existing = await tx
    .select({ periodStart: rentInvoices.periodStart })
    .from(rentInvoices)
    .where(and(eq(rentInvoices.organizationId, t.organizationId), eq(rentInvoices.tenancyId, t.id), eq(rentInvoices.kind, "rent"), ne(rentInvoices.status, "void")));
  const have = new Set(existing.map((e) => e.periodStart));

  const created: { id: string; number: string; periodStart: string; totalPaise: bigint }[] = [];
  for (const p of planned) {
    if (have.has(p.periodStart)) continue;
    const number = await nextDocumentNumber(tx, t.organizationId, "invoice", opts.today);
    const [inv] = await tx
      .insert(rentInvoices)
      .values({
        organizationId: t.organizationId,
        propertyId: t.propertyId,
        unitId: t.unitId,
        tenancyId: t.id,
        number,
        kind: "rent",
        status: statusFor(p.totalPaise, 0n),
        periodStart: p.periodStart,
        periodEnd: p.periodEnd,
        issueDate: opts.today,
        dueDate: p.dueDate,
        graceDays: t.graceDays,
        totalPaise: p.totalPaise,
        createdByUserId: opts.userId,
      })
      .onConflictDoNothing()
      .returning({ id: rentInvoices.id });
    if (!inv) continue;
    await tx.insert(invoiceLineItems).values(
      p.lines.map((l) => ({
        organizationId: t.organizationId,
        invoiceId: inv.id,
        kind: l.kind,
        description: l.description,
        amountPaise: l.amountPaise,
        calculation: l.calculation,
        createdByUserId: opts.userId,
      })),
    );
    created.push({ id: inv.id, number, periodStart: p.periodStart, totalPaise: p.totalPaise });
  }
  if (created.length) await applyCredit(tx, t.organizationId, t.id, opts.userId);
  return created;
}

/** Positive allocation rows, from a payment or a credit source, that haven't been reversed yet. */
export async function unreversedAllocations(tx: Transaction, organizationId: string, where: { paymentId: string } | { tenancyCreditOf: string }) {
  const source =
    "paymentId" in where
      ? eq(paymentAllocations.paymentId, where.paymentId)
      : sql`${paymentAllocations.creditTransactionId} in (select id from credit_transactions where tenancy_id = ${where.tenancyCreditOf} and kind = 'applied')`;
  return tx
    .select()
    .from(paymentAllocations)
    .where(
      and(
        eq(paymentAllocations.organizationId, organizationId),
        source,
        isNull(paymentAllocations.reversesAllocationId),
        sql`not exists (select 1 from payment_allocations r where r.reverses_allocation_id = "payment_allocations"."id")`,
      ),
    )
    .orderBy(asc(paymentAllocations.createdAt));
}
