import "server-only";
import { orgTx } from "@/server/db/org-tx";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { creditTransactions, depositTransactions, rentInvoices, tenancies, user } from "@/db/schema";
import type { Database, DbOrTx, Transaction } from "@/server/db";
import type { OrgContext } from "@/server/permissions/context";
import { requirePermission } from "@/server/permissions/context";
import { AccessDeniedError } from "@/server/permissions/errors";
import { propertyScopeCondition } from "@/server/permissions/property-scope";
import { writeAudit } from "@/server/audit/audit";
import { DomainError } from "@/server/actions";
import { formatInr } from "@/lib/money";
import { formatBusinessDate, todayIST, type BusinessDate } from "@/lib/business-dates";

import { applyCredit, creditBalance, generateInvoicesForTenancy, lockOpenInvoices } from "@/features/invoices/ledger";
import { postPayment } from "@/features/payments/service";
import { recordTenancyEvent, syncUnitOccupancy } from "@/features/tenancies/service";
import type { MoveOutData, RecordDepositData } from "./validation";

type Meta = { ipAddress?: string | null; userAgent?: string | null };
type Opts = Meta & { today?: BusinessDate };
const meta = (o: Opts): Meta => ({ ipAddress: o.ipAddress, userAgent: o.userAgent });

async function lockScopedTenancy(tx: Transaction, ctx: OrgContext, tenancyId: string) {
  const [t] = await tx
    .select()
    .from(tenancies)
    .where(and(eq(tenancies.organizationId, ctx.organizationId), propertyScopeCondition(ctx, tenancies.propertyId), eq(tenancies.id, tenancyId)))
    .for("update");
  if (!t) throw new AccessDeniedError("tenancy_not_accessible");
  return t;
}

export async function depositHeld(tx: DbOrTx, organizationId: string, tenancyId: string): Promise<bigint> {
  const [r] = await tx
    .select({ held: sql<string>`coalesce(sum(${depositTransactions.amountPaise}), 0)` })
    .from(depositTransactions)
    .where(and(eq(depositTransactions.organizationId, organizationId), eq(depositTransactions.tenancyId, tenancyId)));
  return BigInt(r?.held ?? "0");
}

export async function listDepositTransactions(dbx: DbOrTx, ctx: OrgContext, tenancyId: string) {
  requirePermission(ctx, "deposit:read");
  const [t] = await dbx
    .select({ id: tenancies.id })
    .from(tenancies)
    .where(and(eq(tenancies.organizationId, ctx.organizationId), propertyScopeCondition(ctx, tenancies.propertyId), eq(tenancies.id, tenancyId)));
  if (!t) throw new AccessDeniedError("tenancy_not_accessible");
  return dbx
    .select({
      id: depositTransactions.id,
      kind: depositTransactions.kind,
      amountPaise: depositTransactions.amountPaise,
      method: depositTransactions.method,
      occurredOn: depositTransactions.occurredOn,
      reference: depositTransactions.reference,
      note: depositTransactions.note,
      paymentId: depositTransactions.paymentId,
      createdAt: depositTransactions.createdAt,
      actorName: user.name,
    })
    .from(depositTransactions)
    .leftJoin(user, eq(user.id, depositTransactions.createdByUserId))
    .where(and(eq(depositTransactions.organizationId, ctx.organizationId), eq(depositTransactions.tenancyId, tenancyId)))
    .orderBy(asc(depositTransactions.occurredOn), asc(depositTransactions.createdAt));
}

/** Deposit received, refunded, or corrected. Deductions happen in move-out. */
export async function recordDeposit(dbx: Database, ctx: OrgContext, input: RecordDepositData, opts: Opts = {}) {
  requirePermission(ctx, "deposit:record");
  const today = opts.today ?? todayIST();
  if (input.occurredOn > today) throw new DomainError("The date can't be in the future.");
  return orgTx(dbx, ctx, async (tx) => {
    const t = await lockScopedTenancy(tx, ctx, input.tenancyId);
    if (t.status === "draft" || t.status === "cancelled" || t.status === "pending_approval") throw new DomainError("Activate the tenancy before recording its deposit.");
    const held = await depositHeld(tx, ctx.organizationId, t.id);
    const kind = input.kind === "received" ? "received" : input.kind === "refund" ? "refund" : "adjustment";
    const amount = input.kind === "received" || input.kind === "adjustment_up" ? input.amount : -input.amount;
    if (amount < 0n && -amount > held) throw new DomainError(`Only ${formatInr(held)} of deposit is held for this tenancy.`);
    const [row] = await tx
      .insert(depositTransactions)
      .values({
        organizationId: ctx.organizationId,
        propertyId: t.propertyId,
        tenancyId: t.id,
        kind,
        amountPaise: amount,
        method: input.method ?? null,
        occurredOn: input.occurredOn,
        reference: input.reference ?? null,
        note: input.note ?? null,
        createdByUserId: ctx.userId,
      })
      .returning({ id: depositTransactions.id });
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: `deposit.${kind}`,
      entityType: "tenancy",
      entityId: t.id,
      metadata: { depositTransactionId: row!.id, amountPaise: amount.toString() },
      ...meta(opts),
    });
    return { id: row!.id };
  });
}

/* ------------------------------------------------------------------ */
/* Move-out (manifest §11.5)                                           */
/* ------------------------------------------------------------------ */

const MOVE_OUT_FROM = ["active", "notice_given"];

/** What will happen if the tenancy ends on `moveOutDate`. Read-only. */
export async function getMoveOutPreview(dbx: Database, ctx: OrgContext, input: { tenancyId: string; moveOutDate: BusinessDate }, opts: { today?: BusinessDate } = {}) {
  requirePermission(ctx, "tenancy:move_out");
  const today = opts.today ?? todayIST();
  // A transaction that is always rolled back: the preview runs the real generator, so it can't disagree with the real move-out.
  const rollback = new Error("preview");
  let preview: Awaited<ReturnType<typeof computeSettlement>> | undefined;
  try {
    await orgTx(dbx, ctx, async (tx) => {
      const t = await lockScopedTenancy(tx, ctx, input.tenancyId);
      preview = await computeSettlement(tx, ctx, t, input.moveOutDate, today);
      throw rollback;
    });
  } catch (err) {
    if (err !== rollback) throw err;
  }
  return preview!;
}

async function computeSettlement(tx: Transaction, ctx: OrgContext, t: typeof tenancies.$inferSelect, moveOutDate: BusinessDate, today: BusinessDate) {
  if (!MOVE_OUT_FROM.includes(t.status)) throw new DomainError("Only a current tenancy can be moved out.");
  if (moveOutDate < t.startDate) throw new DomainError("The move-out date can't be before the tenancy started.");
  if (moveOutDate > today) throw new DomainError("Record the move-out on or after the day the unit is handed back.");

  // Invoices for periods after the move-out date shouldn't exist.
  const later = await tx
    .select({ id: rentInvoices.id, number: rentInvoices.number, amountPaidPaise: rentInvoices.amountPaidPaise, totalPaise: rentInvoices.totalPaise })
    .from(rentInvoices)
    .where(
      and(
        eq(rentInvoices.organizationId, ctx.organizationId),
        eq(rentInvoices.tenancyId, t.id),
        eq(rentInvoices.kind, "rent"),
        sql`${rentInvoices.status} <> 'void'`,
        gt(rentInvoices.periodStart, moveOutDate),
      ),
    );
  const paidLater = later.filter((i) => i.amountPaidPaise > 0n);
  if (paidLater.length) {
    throw new DomainError(`Invoice ${paidLater[0]!.number} is for a period after the move-out date and has money on it. Reverse that payment first.`);
  }
  for (const i of later) {
    await tx
      .update(rentInvoices)
      .set({ status: "void", voidedAt: new Date(), voidedByUserId: ctx.userId, voidReason: `Tenancy ended on ${formatBusinessDate(moveOutDate)}` })
      .where(eq(rentInvoices.id, i.id));
  }
  // Bill every period up to the move-out date (the last one prorated).
  const finalInvoices = await generateInvoicesForTenancy(tx, { ...t, status: "active" }, { today, userId: ctx.userId, upTo: moveOutDate, endDateOverride: moveOutDate });
  await applyCredit(tx, ctx.organizationId, t.id, ctx.userId);
  const open = await lockOpenInvoices(tx, ctx.organizationId, t.id);
  const duePaise = open.reduce((s, i) => s + i.totalPaise - i.amountPaidPaise, 0n);
  return {
    tenancy: { id: t.id, startDate: t.startDate, endDate: t.endDate, depositAgreedPaise: t.depositAgreedPaise },
    voided: later.map((i) => i.number),
    finalInvoices: finalInvoices.map((i) => ({ number: i.number, periodStart: i.periodStart, totalPaise: i.totalPaise })),
    open: open.map((i) => ({ id: i.id, number: i.number, dueDate: i.dueDate, balancePaise: i.totalPaise - i.amountPaidPaise })),
    duePaise,
    creditPaise: await creditBalance(tx, ctx.organizationId, t.id),
    depositHeldPaise: await depositHeld(tx, ctx.organizationId, t.id),
  };
}

/**
 * One guarded workflow (APPROACH §8): final invoices → deductions → deposit
 * applied to unpaid rent → refund → tenancy moved out → unit vacant. Earlier
 * records are untouched; everything is added as new rows.
 */
export async function moveOut(dbx: Database, ctx: OrgContext, input: MoveOutData, opts: Opts = {}) {
  requirePermission(ctx, "tenancy:move_out");
  const today = opts.today ?? todayIST();
  return orgTx(dbx, ctx, async (tx) => {
    const t = await lockScopedTenancy(tx, ctx, input.tenancyId);
    const s = await computeSettlement(tx, ctx, t, input.moveOutDate, today);

    let held = s.depositHeldPaise;
    const deductionTotal = input.deductions.reduce((sum, d) => sum + d.amount, 0n);
    if (deductionTotal > held) throw new DomainError(`Deductions (${formatInr(deductionTotal)}) are more than the deposit held (${formatInr(held)}).`);

    // Damages and other agreed deductions, each with its note.
    for (const d of input.deductions) {
      await tx.insert(depositTransactions).values({
        organizationId: ctx.organizationId,
        propertyId: t.propertyId,
        tenancyId: t.id,
        kind: "deduction",
        amountPaise: -d.amount,
        occurredOn: input.moveOutDate,
        note: d.description,
        createdByUserId: ctx.userId,
      });
    }
    held -= deductionTotal;

    // Unpaid rent settled from what's left of the deposit, as a real payment with a receipt.
    let appliedPaise = 0n;
    let receiptId: string | null = null;
    if (input.applyDepositToDues && held > 0n && s.duePaise > 0n) {
      appliedPaise = held < s.duePaise ? held : s.duePaise;
      const res = await postPayment(
        tx,
        t,
        { amount: appliedPaise, method: "deposit", paidOn: input.moveOutDate, notes: "Unpaid rent settled from the security deposit at move-out", noCredit: true },
        { userId: ctx.userId, today },
      );
      receiptId = res.receipt.id;
      await tx.insert(depositTransactions).values({
        organizationId: ctx.organizationId,
        propertyId: t.propertyId,
        tenancyId: t.id,
        kind: "deduction",
        amountPaise: -appliedPaise,
        occurredOn: input.moveOutDate,
        note: "Applied to unpaid rent",
        paymentId: res.payment.id,
        createdByUserId: ctx.userId,
      });
      held -= appliedPaise;
    }

    // Whatever remains of the deposit and any advance goes back to the renter.
    const credit = await creditBalance(tx, ctx.organizationId, t.id);
    const refundPaise = held + credit;
    if (refundPaise > 0n && !input.refundMethod) throw new DomainError(`Choose how the refund of ${formatInr(refundPaise)} was paid.`);
    if (held > 0n) {
      await tx.insert(depositTransactions).values({
        organizationId: ctx.organizationId,
        propertyId: t.propertyId,
        tenancyId: t.id,
        kind: "refund",
        amountPaise: -held,
        method: input.refundMethod ?? null,
        occurredOn: input.moveOutDate,
        reference: input.refundReference ?? null,
        note: "Deposit refunded at move-out",
        createdByUserId: ctx.userId,
      });
    }
    if (credit > 0n) {
      await tx.insert(creditTransactions).values({
        organizationId: ctx.organizationId,
        tenancyId: t.id,
        kind: "refund",
        amountPaise: -credit,
        note: `Advance refunded at move-out (${input.refundMethod})`,
        createdByUserId: ctx.userId,
      });
    }

    const remainingDue = s.duePaise - appliedPaise;
    await tx
      .update(tenancies)
      .set({
        status: "moved_out",
        movedOutOn: input.moveOutDate,
        endDate: input.moveOutDate,
        moveOutNotes: input.notes ?? null,
        updatedByUserId: ctx.userId,
      })
      .where(eq(tenancies.id, t.id));
    const summary = {
      moveOutDate: input.moveOutDate,
      voided: s.voided,
      finalInvoices: s.finalInvoices.map((i) => i.number),
      deductionsPaise: deductionTotal.toString(),
      appliedToDuesPaise: appliedPaise.toString(),
      refundPaise: refundPaise.toString(),
      remainingDuePaise: remainingDue.toString(),
    };
    await recordTenancyEvent(tx, ctx.organizationId, t.id, "moved_out", ctx.userId, summary);
    await syncUnitOccupancy(tx, ctx.organizationId, t.unitId, today, ctx.userId);
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "tenancy.moved_out",
      entityType: "tenancy",
      entityId: t.id,
      metadata: summary,
      ...meta(opts),
    });
    return { ...summary, refundPaise, remainingDuePaise: remainingDue, receiptId };
  });
}

