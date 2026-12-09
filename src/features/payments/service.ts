import "server-only";
import { orgTx } from "@/server/db/org-tx";
import { and, asc, count, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import {
  creditTransactions,
  depositTransactions,
  organization,
  organizationSettings,
  paymentAllocations,
  paymentReversals,
  payments,
  properties,
  propertyUnits,
  rentInvoices,
  rentReceipts,
  renters,
  tenancies,
  tenancyRenters,
  user,
  type ReceiptSnapshot,
} from "@/db/schema";
import type { Database, DbOrTx, Transaction } from "@/server/db";
import type { OrgContext } from "@/server/permissions/context";
import { requirePermission } from "@/server/permissions/context";
import { AccessDeniedError } from "@/server/permissions/errors";
import { propertyScopeCondition } from "@/server/permissions/property-scope";
import { writeAudit } from "@/server/audit/audit";
import { DomainError } from "@/server/actions";
import { isUniqueViolation } from "@/server/db/errors";
import { formatBusinessDate, todayIST, type BusinessDate } from "@/lib/business-dates";
import { allocateOldestFirst } from "@/lib/billing";
import { creditBalance, lockInvoices, lockOpenInvoices, nextDocumentNumber, postAllocation, unreversedAllocations } from "@/features/invoices/ledger";
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from "@/features/invoices/status";
import { deliverEmails, notifyRenters, appUrl } from "@/features/notifications/service";
import { receiptMessage } from "@/features/notifications/templates";
import type { ListPaymentsQuery, RecordPaymentData } from "./validation";

export const PAYMENT_PAGE_SIZE = 25;
type Meta = { ipAddress?: string | null; userAgent?: string | null };
type Opts = Meta & { today?: BusinessDate };
const meta = (o: Opts): Meta => ({ ipAddress: o.ipAddress, userAgent: o.userAgent });

function scoped(ctx: OrgContext, ...extra: (SQL | undefined)[]) {
  return and(eq(payments.organizationId, ctx.organizationId), propertyScopeCondition(ctx, payments.propertyId), ...extra);
}

type TenancyRow = typeof tenancies.$inferSelect;

/* ------------------------------------------------------------------ */
/* Posting (internal, shared with move-out)                            */
/* ------------------------------------------------------------------ */

/**
 * Records money received in one transaction: payment → allocations (preferred
 * invoice, then oldest due) → leftover as credit → receipt number → snapshot.
 * The caller holds the tenancy lock and writes the audit record.
 */
export async function postPayment(
  tx: Transaction,
  t: TenancyRow,
  input: {
    amount: bigint;
    method: PaymentMethod;
    paidOn: BusinessDate;
    reference?: string | null;
    notes?: string | null;
    invoiceId?: string;
    idempotencyKey?: string | null;
    /** Restrict allocation to dues only (deposit applied to rent): no credit left over. */
    noCredit?: boolean;
  },
  ctx: { userId: string; today: BusinessDate },
) {
  const open = await lockOpenInvoices(tx, t.organizationId, t.id);
  if (input.invoiceId && !open.some((i) => i.id === input.invoiceId)) {
    throw new DomainError("That invoice is already paid or isn't on this tenancy.");
  }
  const plan = allocateOldestFirst(
    input.amount,
    open.map((i) => ({ id: i.id, balancePaise: i.totalPaise - i.amountPaidPaise, dueDate: i.dueDate, periodStart: i.periodStart })),
    input.invoiceId,
  );
  if (input.noCredit && plan.remainderPaise > 0n) throw new DomainError("That is more than is owed.");

  const [primary] = await tx
    .select({ id: tenancyRenters.renterId })
    .from(tenancyRenters)
    .where(and(eq(tenancyRenters.tenancyId, t.id), eq(tenancyRenters.isPrimary, true)));
  const [p] = await tx
    .insert(payments)
    .values({
      organizationId: t.organizationId,
      propertyId: t.propertyId,
      tenancyId: t.id,
      payerRenterId: primary?.id ?? null,
      amountPaise: input.amount,
      method: input.method,
      paidOn: input.paidOn,
      reference: input.reference ?? null,
      notes: input.notes ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
      createdByUserId: ctx.userId,
    })
    .returning();
  const payment = p!;
  for (const a of plan.allocations) {
    await postAllocation(tx, open.find((i) => i.id === a.invoiceId)!, a.amountPaise, { paymentId: payment.id }, ctx.userId);
  }
  if (plan.remainderPaise > 0n) {
    await tx.insert(creditTransactions).values({
      organizationId: t.organizationId,
      tenancyId: t.id,
      kind: "overpayment",
      amountPaise: plan.remainderPaise,
      paymentId: payment.id,
      note: "Advance / overpayment",
      createdByUserId: ctx.userId,
    });
  }
  const receipt = await issueReceipt(tx, payment, ctx.today);
  return { payment, receipt, allocations: plan.allocations, creditPaise: plan.remainderPaise };
}

async function issueReceipt(tx: Transaction, payment: typeof payments.$inferSelect, today: BusinessDate) {
  const orgId = payment.organizationId;
  const [org] = await tx
    .select({
      name: organization.name,
      ownerName: organizationSettings.ownerName,
      pan: organizationSettings.landlordPan,
      phone: organizationSettings.contactPhone,
      city: organizationSettings.city,
    })
    .from(organization)
    .leftJoin(organizationSettings, eq(organizationSettings.organizationId, organization.id))
    .where(eq(organization.id, orgId));
  const [place] = await tx
    .select({ unitName: propertyUnits.name, propertyName: properties.name })
    .from(tenancies)
    .innerJoin(propertyUnits, eq(propertyUnits.id, tenancies.unitId))
    .innerJoin(properties, eq(properties.id, tenancies.propertyId))
    .where(eq(tenancies.id, payment.tenancyId));
  const [renter] = payment.payerRenterId
    ? await tx.select({ fullName: renters.fullName, phone: renters.phoneNumber }).from(renters).where(eq(renters.id, payment.payerRenterId))
    : [];
  const [recorder] = payment.createdByUserId ? await tx.select({ name: user.name }).from(user).where(eq(user.id, payment.createdByUserId)) : [];
  const lines = await tx
    .select({
      number: rentInvoices.number,
      periodStart: rentInvoices.periodStart,
      periodEnd: rentInvoices.periodEnd,
      status: rentInvoices.status,
      amountPaise: paymentAllocations.amountPaise,
    })
    .from(paymentAllocations)
    .innerJoin(rentInvoices, eq(rentInvoices.id, paymentAllocations.invoiceId))
    .where(eq(paymentAllocations.paymentId, payment.id))
    .orderBy(asc(rentInvoices.dueDate));
  const [credit] = await tx
    .select({ amt: sql<string>`coalesce(sum(${creditTransactions.amountPaise}), 0)` })
    .from(creditTransactions)
    .where(and(eq(creditTransactions.paymentId, payment.id), eq(creditTransactions.kind, "overpayment")));

  const number = await nextDocumentNumber(tx, orgId, "receipt", today);
  const snapshot: ReceiptSnapshot = {
    number,
    issuedOn: today,
    organizationName: org?.name ?? "",
    landlordName: org?.ownerName ?? org?.name ?? "",
    landlordPan: org?.pan ?? null,
    landlordPhone: org?.phone ?? null,
    landlordCity: org?.city ?? "",
    renterName: renter?.fullName ?? "Renter",
    renterPhone: renter?.phone ?? null,
    propertyName: place?.propertyName ?? "",
    unitName: place?.unitName ?? "",
    amountPaise: payment.amountPaise.toString(),
    method: PAYMENT_METHOD_LABELS[payment.method],
    paidOn: payment.paidOn,
    reference: payment.reference,
    recordedBy: recorder?.name ?? null,
    recordedAt: payment.createdAt.toISOString(),
    lines: lines.map((l) => ({
      invoiceNumber: l.number,
      period: l.periodStart && l.periodEnd ? `${formatBusinessDate(l.periodStart)} – ${formatBusinessDate(l.periodEnd)}` : null,
      amountPaise: l.amountPaise.toString(),
      settled: l.status === "paid",
    })),
    creditPaise: credit?.amt ?? "0",
    coverage: lines.length === 0 ? "advance" : lines.every((l) => l.status === "paid") ? "full" : "partial",
  };
  const [r] = await tx.insert(rentReceipts).values({ organizationId: orgId, paymentId: payment.id, number, snapshot }).returning({ id: rentReceipts.id, number: rentReceipts.number, snapshot: rentReceipts.snapshot });
  return r!;
}

/* ------------------------------------------------------------------ */
/* Mutations                                                           */
/* ------------------------------------------------------------------ */

async function existingByKey(dbx: DbOrTx, organizationId: string, key: string) {
  const [hit] = await dbx
    .select({ paymentId: payments.id, receiptId: rentReceipts.id })
    .from(payments)
    .leftJoin(rentReceipts, eq(rentReceipts.paymentId, payments.id))
    .where(and(eq(payments.organizationId, organizationId), eq(payments.idempotencyKey, key)));
  return hit ?? null;
}

/** Manifest §11.4: record an offline payment against a tenancy. */
export async function recordPayment(dbx: Database, ctx: OrgContext, input: RecordPaymentData, opts: Opts = {}) {
  requirePermission(ctx, "payment:record");
  const today = opts.today ?? todayIST();
  if (input.paidOn > today) throw new DomainError("The date received can't be in the future.");
  const replay = await existingByKey(dbx, ctx.organizationId, input.idempotencyKey);
  if (replay) return { ...replay, replayed: true };
  try {
    const result = await orgTx(dbx, ctx, async (tx) => {
      const [t] = await tx
        .select()
        .from(tenancies)
        .where(and(eq(tenancies.organizationId, ctx.organizationId), propertyScopeCondition(ctx, tenancies.propertyId), eq(tenancies.id, input.tenancyId)))
        .for("update");
      if (!t) throw new AccessDeniedError("tenancy_not_accessible");
      if (!["scheduled", "active", "notice_given", "moved_out"].includes(t.status)) {
        throw new DomainError("Payments can be recorded once a tenancy is activated.");
      }
      const res = await postPayment(tx, t, input, { userId: ctx.userId, today });
      await writeAudit(tx, {
        organizationId: ctx.organizationId,
        actor: { type: "user", userId: ctx.userId },
        action: "payment.recorded",
        entityType: "payment",
        entityId: res.payment.id,
        metadata: {
          tenancyId: t.id,
          amountPaise: input.amount.toString(),
          method: input.method,
          receipt: res.receipt.number,
          allocated: res.allocations.map((a) => ({ invoiceId: a.invoiceId, amountPaise: a.amountPaise.toString() })),
          creditPaise: res.creditPaise.toString(),
        },
        ...meta(opts),
      });
      // Tell the renters: in-app in the portal, and the receipt by email (ADR-041).
      const snap = res.receipt.snapshot;
      const facts = {
        organizationName: snap.organizationName,
        amountPaise: input.amount,
        receiptNumber: res.receipt.number,
        paidOn: input.paidOn,
        unitLabel: `${snap.propertyName} · ${snap.unitName}`,
      };
      const portalLink = `/portal/receipts/${res.receipt.id}`;
      const generic = receiptMessage({ ...facts, renterName: "" });
      const note = await notifyRenters(tx, {
        organizationId: ctx.organizationId,
        tenancyId: t.id,
        kind: "payment_received",
        title: generic.title,
        body: generic.body,
        portalLink,
        key: `payment:${res.payment.id}`,
        createdByUserId: ctx.userId,
        email: (r) => {
          const m = receiptMessage({ ...facts, renterName: r.fullName.split(/\s+/)[0] ?? r.fullName }, appUrl(portalLink));
          return { subject: m.emailSubject, text: m.text };
        },
      });
      return { paymentId: res.payment.id, receiptId: res.receipt.id, replayed: false, emailIds: note.emailIds };
    });
    // Email after commit, so a slow or failing provider never blocks recording the payment.
    await deliverEmails(dbx, { ids: result.emailIds });
    return { paymentId: result.paymentId, receiptId: result.receiptId, replayed: false };
  } catch (err) {
    // Two submits of the same form raced: the loser returns the winner's payment.
    if (isUniqueViolation(err, "payments_org_idempotency_uq")) {
      const hit = await existingByKey(dbx, ctx.organizationId, input.idempotencyKey);
      if (hit) return { ...hit, replayed: true };
    }
    throw err;
  }
}

/**
 * Undo a payment recorded by mistake. Nothing is deleted: allocations get
 * negative twins, its credit is taken back (unwinding later uses of that
 * credit if needed), the receipt is marked cancelled.
 */
export async function reversePayment(dbx: Database, ctx: OrgContext, input: { paymentId: string; reason: string }, opts: Opts = {}) {
  requirePermission(ctx, "payment:reverse");
  const today = opts.today ?? todayIST();
  return orgTx(dbx, ctx, async (tx) => {
    const [pay] = await tx.select().from(payments).where(scoped(ctx, eq(payments.id, input.paymentId))).limit(1);
    if (!pay) throw new AccessDeniedError("payment_not_accessible");
    await tx.select({ id: tenancies.id }).from(tenancies).where(eq(tenancies.id, pay.tenancyId)).for("update");
    const [locked] = await tx.select().from(payments).where(eq(payments.id, pay.id)).for("update");
    if (!locked || locked.status !== "recorded") throw new DomainError("This payment is already reversed.");

    // 1. Take the money back off each invoice.
    const allocs = await unreversedAllocations(tx, ctx.organizationId, { paymentId: pay.id });
    const invoices = await lockInvoices(tx, ctx.organizationId, [...new Set(allocs.map((a) => a.invoiceId))]);
    for (const a of allocs) {
      await postAllocation(tx, invoices.find((i) => i.id === a.invoiceId)!, -a.amountPaise, { paymentId: pay.id }, ctx.userId, a.id);
    }

    // 2. Take back the credit it created; if some was already used, unwind the newest uses first.
    const [own] = await tx
      .select({ amt: sql<string>`coalesce(sum(${creditTransactions.amountPaise}), 0)` })
      .from(creditTransactions)
      .where(and(eq(creditTransactions.paymentId, pay.id), inArray(creditTransactions.kind, ["overpayment", "reversal"])));
    const ownCredit = BigInt(own?.amt ?? "0");
    if (ownCredit > 0n) {
      let balance = await creditBalance(tx, ctx.organizationId, pay.tenancyId);
      if (balance < ownCredit) {
        const used = (await unreversedAllocations(tx, ctx.organizationId, { tenancyCreditOf: pay.tenancyId })).reverse();
        for (const u of used) {
          if (balance >= ownCredit) break;
          const [inv] = await lockInvoices(tx, ctx.organizationId, [u.invoiceId]);
          const [ct] = await tx
            .insert(creditTransactions)
            .values({ organizationId: ctx.organizationId, tenancyId: pay.tenancyId, kind: "reversal", amountPaise: u.amountPaise, invoiceId: u.invoiceId, note: "Credit use undone: payment reversed", createdByUserId: ctx.userId })
            .returning({ id: creditTransactions.id });
          await postAllocation(tx, inv!, -u.amountPaise, { creditTransactionId: ct!.id }, ctx.userId, u.id);
          balance += u.amountPaise;
        }
      }
      await tx.insert(creditTransactions).values({
        organizationId: ctx.organizationId,
        tenancyId: pay.tenancyId,
        kind: "reversal",
        amountPaise: -ownCredit,
        paymentId: pay.id,
        note: "Payment reversed",
        createdByUserId: ctx.userId,
      });
    }

    // 3. Money taken from the deposit goes back into it.
    if (pay.method === "deposit") {
      await tx.insert(depositTransactions).values({
        organizationId: ctx.organizationId,
        propertyId: pay.propertyId,
        tenancyId: pay.tenancyId,
        kind: "adjustment",
        amountPaise: pay.amountPaise,
        occurredOn: today,
        note: `Returned to deposit: adjustment reversed (${input.reason})`,
        paymentId: pay.id,
        createdByUserId: ctx.userId,
      });
    }

    await tx.update(payments).set({ status: "reversed", reversedAt: new Date() }).where(eq(payments.id, pay.id));
    await tx.insert(paymentReversals).values({ organizationId: ctx.organizationId, paymentId: pay.id, reason: input.reason, createdByUserId: ctx.userId });
    await tx.update(rentReceipts).set({ status: "cancelled", cancelledAt: new Date() }).where(eq(rentReceipts.paymentId, pay.id));
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "payment.reversed",
      entityType: "payment",
      entityId: pay.id,
      metadata: { amountPaise: pay.amountPaise.toString(), reason: input.reason },
      ...meta(opts),
    });
  });
}

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

const recorderName = sql<string | null>`(select u.name from "user" u where u.id = "payments"."created_by_user_id")`;
const payerName = sql<string | null>`(select r.full_name from renters r where r.id = "payments"."payer_renter_id")`;

export async function listPayments(dbx: DbOrTx, ctx: OrgContext, query: ListPaymentsQuery, opts: { tenancyId?: string } = {}) {
  requirePermission(ctx, "payment:read");
  const filters: (SQL | undefined)[] = [];
  if (query.propertyId) filters.push(eq(payments.propertyId, query.propertyId));
  if (opts.tenancyId) filters.push(eq(payments.tenancyId, opts.tenancyId));
  if (query.q) {
    const like = `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    filters.push(
      or(
        ilike(payments.reference, like),
        ilike(rentReceipts.number, like),
        ilike(propertyUnits.name, like),
        sql`exists (select 1 from renters r where r.id = ${payments.payerRenterId} and (r.full_name ilike ${like} or r.phone_number ilike ${like}))`,
      ),
    );
  }
  const where = scoped(ctx, ...filters);
  const from = () =>
    dbx
      .select({
        id: payments.id,
        amountPaise: payments.amountPaise,
        method: payments.method,
        paidOn: payments.paidOn,
        reference: payments.reference,
        status: payments.status,
        createdAt: payments.createdAt,
        tenancyId: payments.tenancyId,
        receiptId: rentReceipts.id,
        receiptNumber: rentReceipts.number,
        unitName: propertyUnits.name,
        propertyName: properties.name,
        payerName,
        recorderName,
      })
      .from(payments)
      .innerJoin(tenancies, eq(tenancies.id, payments.tenancyId))
      .innerJoin(propertyUnits, eq(propertyUnits.id, tenancies.unitId))
      .innerJoin(properties, eq(properties.id, payments.propertyId))
      .leftJoin(rentReceipts, eq(rentReceipts.paymentId, payments.id));
  const [rows, [totals]] = await Promise.all([
    from()
      .where(where)
      .orderBy(desc(payments.paidOn), desc(payments.createdAt))
      .limit(PAYMENT_PAGE_SIZE)
      .offset((query.page - 1) * PAYMENT_PAGE_SIZE),
    dbx
      .select({ n: count() })
      .from(payments)
      .innerJoin(tenancies, eq(tenancies.id, payments.tenancyId))
      .innerJoin(propertyUnits, eq(propertyUnits.id, tenancies.unitId))
      .leftJoin(rentReceipts, eq(rentReceipts.paymentId, payments.id))
      .where(where),
  ]);
  return { rows, total: totals?.n ?? 0, page: query.page, pageSize: PAYMENT_PAGE_SIZE };
}

export async function getPaymentDetail(dbx: DbOrTx, ctx: OrgContext, paymentId: string) {
  requirePermission(ctx, "payment:read");
  const [p] = await dbx
    .select({
      payment: payments,
      receiptId: rentReceipts.id,
      receiptNumber: rentReceipts.number,
      receiptStatus: rentReceipts.status,
      unitName: propertyUnits.name,
      propertyName: properties.name,
      payerName,
      recorderName,
      reversalReason: paymentReversals.reason,
      reversedBy: sql<string | null>`(select u.name from "user" u where u.id = ${paymentReversals.createdByUserId})`,
    })
    .from(payments)
    .innerJoin(tenancies, eq(tenancies.id, payments.tenancyId))
    .innerJoin(propertyUnits, eq(propertyUnits.id, tenancies.unitId))
    .innerJoin(properties, eq(properties.id, payments.propertyId))
    .leftJoin(rentReceipts, eq(rentReceipts.paymentId, payments.id))
    .leftJoin(paymentReversals, eq(paymentReversals.paymentId, payments.id))
    .where(scoped(ctx, eq(payments.id, paymentId)))
    .limit(1);
  if (!p) throw new AccessDeniedError("payment_not_accessible");
  const [allocations, credit] = await Promise.all([
    dbx
      .select({
        id: paymentAllocations.id,
        invoiceId: rentInvoices.id,
        number: rentInvoices.number,
        periodStart: rentInvoices.periodStart,
        periodEnd: rentInvoices.periodEnd,
        amountPaise: paymentAllocations.amountPaise,
      })
      .from(paymentAllocations)
      .innerJoin(rentInvoices, eq(rentInvoices.id, paymentAllocations.invoiceId))
      .where(and(eq(paymentAllocations.organizationId, ctx.organizationId), eq(paymentAllocations.paymentId, paymentId)))
      .orderBy(asc(paymentAllocations.createdAt)),
    dbx
      .select({ amt: sql<string>`coalesce(sum(${creditTransactions.amountPaise}) filter (where ${creditTransactions.kind} = 'overpayment'), 0)` })
      .from(creditTransactions)
      .where(and(eq(creditTransactions.organizationId, ctx.organizationId), eq(creditTransactions.paymentId, paymentId))),
  ]);
  return { ...p, allocations, creditPaise: BigInt(credit[0]?.amt ?? "0") };
}

/** Receipt with the frozen snapshot. Scoped through its payment. */
export async function getReceipt(dbx: DbOrTx, ctx: OrgContext, receiptId: string) {
  requirePermission(ctx, "payment:read");
  const [r] = await dbx
    .select({ id: rentReceipts.id, number: rentReceipts.number, status: rentReceipts.status, snapshot: rentReceipts.snapshot, paymentId: rentReceipts.paymentId, issuedAt: rentReceipts.issuedAt })
    .from(rentReceipts)
    .innerJoin(payments, eq(payments.id, rentReceipts.paymentId))
    .where(and(eq(rentReceipts.organizationId, ctx.organizationId), scoped(ctx)!, eq(rentReceipts.id, receiptId)))
    .limit(1);
  if (!r) throw new AccessDeniedError("receipt_not_accessible");
  return r;
}
