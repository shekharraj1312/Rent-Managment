import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { closeDb, db } from "@/server/db";
import { invoiceLineItems, organizationSettings, payments, rentInvoices, tenancies } from "@/db/schema";
import { DomainError } from "@/server/actions";
import type { OrgContext } from "@/server/permissions/context";
import { createProperty } from "@/features/properties/service";
import { createUnit, getAccessibleUnit } from "@/features/units/service";
import { cancelTenancy, createTenancy, getTenancyDetail, renewTenancy, reviseRent } from "@/features/tenancies/service";
import {
  adjustInvoice,
  createChargeInvoice,
  generateDueInvoices,
  getInvoiceDetail,
  getTenancyAccount,
  listInvoices,
  runDailyBilling,
  voidInvoice,
} from "@/features/invoices/service";
import { listInvoicesQuerySchema } from "@/features/invoices/validation";
import { getPaymentDetail, getReceipt, recordPayment, reversePayment } from "@/features/payments/service";
import { recordPaymentSchema } from "@/features/payments/validation";
import { depositHeld, getMoveOutPreview, listDepositTransactions, moveOut, recordDeposit } from "@/features/deposits/service";
import { moveOutSchema, recordDepositSchema } from "@/features/deposits/validation";
import { addMember, createTestOrganization, createTestUser, orgContext, propertyInput, tenancyInput, unitInput } from "../support/factories";

const TODAY = "2027-01-15";
let owner: OrgContext;
let accountant: OrgContext;

async function activeTenancy(overrides: Parameters<typeof tenancyInput>[1] = {}, today = TODAY) {
  const { propertyId } = await createProperty(db, owner, propertyInput());
  const { unitId } = await createUnit(db, owner, propertyId, unitInput());
  const { tenancyId } = await createTenancy(db, owner, tenancyInput(unitId, { activate: true, ...overrides }), { today });
  return { tenancyId, unitId, propertyId };
}
const invoicesOf = (tenancyId: string) =>
  db.select().from(rentInvoices).where(eq(rentInvoices.tenancyId, tenancyId)).orderBy(rentInvoices.periodStart, rentInvoices.createdAt);
const pay = (ctx: OrgContext, tenancyId: string, amount: string, extra: Record<string, string> = {}, today = TODAY) =>
  recordPayment(db, ctx, recordPaymentSchema.parse({ tenancyId, amount, method: "upi", paidOn: today, idempotencyKey: randomUUID(), ...extra }), { today });

beforeAll(async () => {
  const u = await createTestUser("Owner");
  const orgId = await createTestOrganization(u.id, "Billing Org");
  owner = await orgContext(u.id, orgId);
  const a = await createTestUser("Accountant");
  await addMember(orgId, a.id, "accountant");
  accountant = await orgContext(a.id, orgId);
});

afterAll(async () => {
  await closeDb();
});

describe("invoice generation", () => {
  it("activation issues the first invoice straight away, numbered for the Indian financial year", async () => {
    const { tenancyId } = await activeTenancy({ startDate: "2027-01-10" });
    const [inv] = await invoicesOf(tenancyId);
    expect(inv).toMatchObject({ kind: "rent", status: "open", periodStart: "2027-01-10", periodEnd: "2027-01-31", dueDate: "2027-01-10", issueDate: TODAY });
    expect(inv!.totalPaise).toBe(532258n); // 7500 × 22 ÷ 31 = 5322.58
    expect(inv!.number).toMatch(/^INV\/2026-27\/\d{6}$/);
    const d = await getInvoiceDetail(db, owner, inv!.id);
    expect(d.lines).toEqual([expect.objectContaining({ kind: "rent", amountPaise: 532258n, calculation: "Rent ₹7,500 × 22 ÷ 31 days" })]);
  });

  it("IDEMPOTENT: the daily job and manual runs never duplicate an invoice, even concurrently", async () => {
    const { tenancyId } = await activeTenancy();
    await runDailyBilling(db, { today: "2027-02-27", organizationId: owner.organizationId }); // Feb + Mar (lead 5 days)
    await runDailyBilling(db, { today: "2027-02-27", organizationId: owner.organizationId });
    await Promise.all([
      generateDueInvoices(db, owner, tenancyId, { today: "2027-02-27" }),
      generateDueInvoices(db, owner, tenancyId, { today: "2027-02-27" }),
      runDailyBilling(db, { today: "2027-02-27", organizationId: owner.organizationId }),
    ]);
    const invs = await invoicesOf(tenancyId);
    expect(invs.map((i) => i.periodStart)).toEqual(["2027-01-01", "2027-02-01", "2027-03-01"]);
    expect(new Set(invs.map((i) => i.number)).size).toBe(3);
  });

  it("the unique index refuses a duplicate period even if the application is bypassed; a void period can be reissued", async () => {
    const { tenancyId } = await activeTenancy();
    const [inv] = await invoicesOf(tenancyId);
    const dup = db.transaction(async (tx) => {
      const [copy] = await tx
        .insert(rentInvoices)
        .values({ ...inv!, id: randomUUID(), number: `${inv!.number}-dup` })
        .returning();
      await tx.insert(invoiceLineItems).values({ organizationId: inv!.organizationId, invoiceId: copy!.id, kind: "rent", description: "Rent", amountPaise: inv!.totalPaise });
    });
    await expect(dup).rejects.toMatchObject({ cause: expect.objectContaining({ constraint: "rent_invoices_tenancy_period_uidx" }) });

    await voidInvoice(db, owner, { invoiceId: inv!.id, reason: "Wrong rent entered" });
    await generateDueInvoices(db, owner, tenancyId, { today: TODAY });
    const invs = await invoicesOf(tenancyId);
    expect(invs.map((i) => [i.periodStart, i.status])).toEqual([
      ["2027-01-01", "void"],
      ["2027-01-01", "open"],
    ]);
  });

  it("the daily job starts upcoming tenancies and bills them within the lead days", async () => {
    const { tenancyId } = await activeTenancy({ startDate: "2027-03-01" });
    expect(await invoicesOf(tenancyId)).toHaveLength(0); // more than 5 days away
    const run = await runDailyBilling(db, { today: "2027-02-25", organizationId: owner.organizationId });
    expect(run.failed).toBe(0);
    expect((await invoicesOf(tenancyId)).map((i) => i.periodStart)).toEqual(["2027-03-01"]);
    await runDailyBilling(db, { today: "2027-03-01", organizationId: owner.organizationId });
    expect((await db.select({ s: tenancies.status }).from(tenancies).where(eq(tenancies.id, tenancyId)))[0]!.s).toBe("active");
  });

  it("does not bill months before 'start billing from' for a tenancy older than RentEase", async () => {
    const { tenancyId } = await activeTenancy({ startDate: "2025-06-10", billingStartsOn: "2027-01-01" });
    expect((await invoicesOf(tenancyId)).map((i) => i.periodStart)).toEqual(["2027-01-01"]);
  });

  it("numbers restart in a new financial year, gap-free within it", async () => {
    const u = await createTestUser("FY Owner");
    const org = await createTestOrganization(u.id, "FY Org");
    const ctx = await orgContext(u.id, org);
    const { propertyId } = await createProperty(db, ctx, propertyInput());
    const { unitId } = await createUnit(db, ctx, propertyId, unitInput());
    const { tenancyId } = await createTenancy(db, ctx, tenancyInput(unitId, { startDate: "2027-03-01", activate: true }), { today: "2027-03-01" });
    await generateDueInvoices(db, ctx, tenancyId, { today: "2027-04-01" });
    expect((await invoicesOf(tenancyId)).map((i) => i.number)).toEqual(["INV/2026-27/000001", "INV/2027-28/000001"]);
  });

  it("uses the rent in force on each period's first day; rent can't change inside an invoiced period", async () => {
    const { tenancyId } = await activeTenancy();
    await expect(reviseRent(db, owner, { tenancyId, effectiveFrom: "2027-01-01", rent: 800000n }, { today: TODAY })).rejects.toThrow(/already bills the period/);
    await reviseRent(db, owner, { tenancyId, effectiveFrom: "2027-02-01", rent: 800000n }, { today: TODAY });
    await generateDueInvoices(db, owner, tenancyId, { today: "2027-01-28" });
    expect((await invoicesOf(tenancyId)).map((i) => i.totalPaise)).toEqual([750000n, 800000n]);
    await expect(renewTenancy(db, owner, { tenancyId, newEndDate: "2027-12-31", newRent: 900000n, effectiveFrom: "2027-02-01" }, { today: TODAY })).rejects.toThrow(
      /already bills the period/,
    );
  });
});

describe("payments", () => {
  it("PARTIAL and MULTIPLE payments give the right balance, with sequential receipts marked partial then full", async () => {
    const { tenancyId } = await activeTenancy();
    const [inv] = await invoicesOf(tenancyId);
    const r1 = await pay(owner, tenancyId, "3,000");
    let now = (await invoicesOf(tenancyId))[0]!;
    expect([now.status, now.totalPaise - now.amountPaidPaise]).toEqual(["partially_paid", 450000n]);
    const r2 = await pay(accountant, tenancyId, "4500", { method: "cash" });
    now = (await invoicesOf(tenancyId))[0]!;
    expect([now.status, now.amountPaidPaise]).toEqual(["paid", 750000n]);

    const [rc1, rc2] = [await getReceipt(db, owner, r1.receiptId!), await getReceipt(db, owner, r2.receiptId!)];
    expect(rc1.snapshot.coverage).toBe("partial");
    expect(rc2.snapshot.coverage).toBe("full");
    const n1 = Number(rc1.number.split("/")[2]);
    expect(rc2.number).toBe(`RCPT/2026-27/${String(n1 + 1).padStart(6, "0")}`);
    // Receipt totals match the confirmed allocation (acceptance #9).
    expect(rc1.snapshot.lines).toEqual([expect.objectContaining({ invoiceNumber: inv!.number, amountPaise: "300000", settled: false })]);
    expect(rc2.snapshot).toMatchObject({ method: "Cash", amountPaise: "450000", renterName: "Sunita Devi", recordedBy: "Accountant" });
  });

  it("one payment covers the oldest invoices first; the rest becomes credit that pays the next invoice", async () => {
    const { tenancyId } = await activeTenancy();
    await generateDueInvoices(db, owner, tenancyId, { today: "2027-01-28" }); // Feb
    const { paymentId } = await pay(owner, tenancyId, "16000");
    const [jan, feb] = await invoicesOf(tenancyId);
    expect([jan!.status, feb!.status]).toEqual(["paid", "paid"]);
    const detail = await getPaymentDetail(db, owner, paymentId);
    expect(detail.allocations.map((a) => a.amountPaise)).toEqual([750000n, 750000n]);
    expect(detail.creditPaise).toBe(100000n);
    expect((await getTenancyAccount(db, owner, tenancyId)).creditPaise).toBe(100000n);

    await generateDueInvoices(db, owner, tenancyId, { today: "2027-02-27" }); // Mar: credit applied automatically
    const mar = (await invoicesOf(tenancyId))[2]!;
    expect([mar.status, mar.amountPaidPaise]).toEqual(["partially_paid", 100000n]);
    expect((await getTenancyAccount(db, owner, tenancyId)).creditPaise).toBe(0n);
  });

  it("a preferred invoice is paid first", async () => {
    const { tenancyId } = await activeTenancy();
    await generateDueInvoices(db, owner, tenancyId, { today: "2027-01-28" });
    const [jan, feb] = await invoicesOf(tenancyId);
    await pay(owner, tenancyId, "7500", { invoiceId: feb!.id });
    const after = await invoicesOf(tenancyId);
    expect(after.map((i) => [i.id, i.status])).toEqual([
      [jan!.id, "open"],
      [feb!.id, "paid"],
    ]);
  });

  it("a double-submitted form records one payment, even when both submits race", async () => {
    const { tenancyId } = await activeTenancy();
    const key = randomUUID();
    const input = recordPaymentSchema.parse({ tenancyId, amount: "1000", method: "cash", paidOn: TODAY, idempotencyKey: key });
    const [a, b] = await Promise.all([recordPayment(db, owner, input, { today: TODAY }), recordPayment(db, owner, input, { today: TODAY })]);
    expect(a.paymentId).toBe(b.paymentId);
    const again = await recordPayment(db, owner, input, { today: TODAY });
    expect(again).toMatchObject({ paymentId: a.paymentId, replayed: true });
    expect(await db.select().from(payments).where(eq(payments.tenancyId, tenancyId))).toHaveLength(1);
  });

  it("WEBHOOK RETRIES: a gateway event can be stored only once (manifest §13.2 #7)", async () => {
    // No gateway is integrated in MVP-A; the database already refuses a second
    // payment for the same (provider, provider_event_id), so a retried webhook
    // can't duplicate money once one is added.
    const { tenancyId } = await activeTenancy();
    const [t] = await db.select({ propertyId: tenancies.propertyId }).from(tenancies).where(eq(tenancies.id, tenancyId));
    const row = (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) =>
      tx.insert(payments).values({
        organizationId: owner.organizationId,
        propertyId: t!.propertyId,
        tenancyId,
        amountPaise: 100000n,
        method: "payment_gateway",
        paidOn: TODAY,
        provider: "razorpay",
        providerEventId: `evt_${tenancyId}`,
      });
    // The second insert fails at once on the unique index (allocation checks are deferred to commit).
    const err = await db
      .transaction(async (tx) => {
        await row(tx);
        await row(tx);
      })
      .catch((e) => e);
    expect(err.cause?.code ?? err.code).toBe("23505");
    expect(err.cause?.constraint ?? err.constraint).toBe("payments_provider_event_uq");
    expect(await db.select().from(payments).where(eq(payments.tenancyId, tenancyId))).toHaveLength(0);
  });

  it("refuses future dates and payments on drafts", async () => {
    const { tenancyId } = await activeTenancy();
    await expect(pay(owner, tenancyId, "100", { paidOn: "2027-01-16" })).rejects.toBeInstanceOf(DomainError);
    const { propertyId } = await createProperty(db, owner, propertyInput());
    const { unitId } = await createUnit(db, owner, propertyId, unitInput());
    const draft = await createTenancy(db, owner, tenancyInput(unitId), { today: TODAY });
    await expect(pay(owner, draft.tenancyId, "100")).rejects.toThrow(/once a tenancy is activated/);
  });

  it("REVERSAL restores balances, cancels the receipt, and unwinds credit already used", async () => {
    const { tenancyId } = await activeTenancy();
    const { paymentId, receiptId } = await pay(owner, tenancyId, "9000"); // Jan paid + 1500 credit
    await generateDueInvoices(db, owner, tenancyId, { today: "2027-01-28" }); // Feb takes the 1500 credit
    expect((await invoicesOf(tenancyId))[1]!.amountPaidPaise).toBe(150000n);

    await expect(reversePayment(db, owner, { paymentId, reason: "x" })).rejects.toThrow(); // reason too short (DB check)
    await reversePayment(db, accountant, { paymentId, reason: "Entered against the wrong renter" });
    const [jan, feb] = await invoicesOf(tenancyId);
    expect([jan!.status, jan!.amountPaidPaise, feb!.status, feb!.amountPaidPaise]).toEqual(["open", 0n, "open", 0n]);
    expect((await getTenancyAccount(db, owner, tenancyId)).creditPaise).toBe(0n);
    const receipt = await getReceipt(db, owner, receiptId!);
    expect(receipt.status).toBe("cancelled");
    expect(receipt.snapshot.amountPaise).toBe("900000"); // unchanged
    await expect(reversePayment(db, owner, { paymentId, reason: "again please" })).rejects.toThrow(/already reversed/);
  });
});

describe("financial history can't be rewritten", () => {
  it("blocks editing amounts, deleting rows, or totals that disagree with their lines", async () => {
    const { tenancyId } = await activeTenancy();
    const [inv] = await invoicesOf(tenancyId);
    const { paymentId } = await pay(owner, tenancyId, "1000");
    await expect(db.update(rentInvoices).set({ periodStart: "2027-01-02" }).where(eq(rentInvoices.id, inv!.id))).rejects.toThrow();
    await expect(db.update(rentInvoices).set({ totalPaise: 1n }).where(eq(rentInvoices.id, inv!.id))).rejects.toThrow(); // total ≠ lines at commit
    await expect(db.delete(invoiceLineItems).where(eq(invoiceLineItems.invoiceId, inv!.id))).rejects.toThrow();
    await expect(db.update(payments).set({ amountPaise: 1n }).where(eq(payments.id, paymentId))).rejects.toThrow();
    await expect(db.delete(payments).where(eq(payments.id, paymentId))).rejects.toThrow();
    await expect(db.execute(sql`update rent_receipts set snapshot = '{}'::jsonb where payment_id = ${paymentId}`)).rejects.toThrow();
    await expect(db.execute(sql`truncate payments cascade`)).rejects.toThrow();
  });

  it("corrections are adjustment lines; a reduction can't exceed what's owed; void needs no money on it", async () => {
    const { tenancyId } = await activeTenancy();
    const [inv] = await invoicesOf(tenancyId);
    await pay(owner, tenancyId, "7000");
    await expect(adjustInvoice(db, owner, { invoiceId: inv!.id, direction: "credit", amount: 60000n, description: "Too much" })).rejects.toBeInstanceOf(DomainError);
    await adjustInvoice(db, owner, { invoiceId: inv!.id, direction: "credit", amount: 50000n, description: "Discount for repairs" });
    let now = (await invoicesOf(tenancyId))[0]!;
    expect([now.totalPaise, now.status]).toEqual([700000n, "paid"]);
    await adjustInvoice(db, owner, { invoiceId: inv!.id, direction: "charge", amount: 20000n, description: "Electricity" });
    now = (await invoicesOf(tenancyId))[0]!;
    expect([now.totalPaise, now.status]).toEqual([720000n, "partially_paid"]);
    const d = await getInvoiceDetail(db, owner, inv!.id);
    expect(d.lines.map((l) => [l.kind, l.amountPaise])).toEqual([
      ["rent", 750000n],
      ["adjustment", -50000n],
      ["adjustment", 20000n],
    ]);
    await expect(voidInvoice(db, owner, { invoiceId: inv!.id, reason: "Mistake" })).rejects.toThrow(/Reverse those payments/);
  });

  it("a one-off charge is its own invoice", async () => {
    const { tenancyId } = await activeTenancy();
    const { number } = await createChargeInvoice(db, owner, { tenancyId, description: "Electricity Dec", amount: 120000n, dueDate: "2027-01-20" }, { today: TODAY });
    expect(number).toMatch(/^INV\//);
    const list = await listInvoices(db, owner, listInvoicesQuerySchema.parse({ q: "Electricity" }), { today: TODAY, tenancyId });
    expect(list.total).toBe(0); // search covers number, renter, unit and property, not line text
    const all = await listInvoices(db, owner, listInvoicesQuerySchema.parse({ view: "unpaid" }), { today: TODAY, tenancyId });
    expect(all.rows.map((r) => r.kind).sort()).toEqual(["adhoc", "rent"]);
  });

  it("overdue is derived from due date plus grace days in India", async () => {
    const { tenancyId } = await activeTenancy(); // Jan due 05, grace 3
    expect((await listInvoices(db, owner, listInvoicesQuerySchema.parse({ view: "overdue" }), { today: "2027-01-08", tenancyId })).total).toBe(0);
    expect((await listInvoices(db, owner, listInvoicesQuerySchema.parse({ view: "overdue" }), { today: "2027-01-09", tenancyId })).total).toBe(1);
  });
});

describe("cancel after billing", () => {
  it("voids unpaid invoices when cancelling; refuses once money has moved", async () => {
    const a = await activeTenancy();
    await cancelTenancy(db, owner, { tenancyId: a.tenancyId, reason: "Entered by mistake" }, { today: TODAY });
    expect((await invoicesOf(a.tenancyId)).map((i) => i.status)).toEqual(["void"]);

    const b = await activeTenancy();
    await pay(owner, b.tenancyId, "100");
    await expect(cancelTenancy(db, owner, { tenancyId: b.tenancyId, reason: "Mistake" }, { today: TODAY })).rejects.toThrow(/Payments are recorded/);
  });
});

describe("deposit and move-out", () => {
  const deposit = (tenancyId: string, kind: string, amount: string, extra: Record<string, string> = {}) =>
    recordDeposit(db, owner, recordDepositSchema.parse({ tenancyId, kind, amount, method: "cash", occurredOn: TODAY, ...extra }), { today: TODAY });

  it("keeps a ledger; refunds can't exceed what's held", async () => {
    const { tenancyId } = await activeTenancy({ deposit: "15000" });
    await deposit(tenancyId, "received", "15000");
    await expect(deposit(tenancyId, "refund", "15001")).rejects.toThrow(/Only ₹15,000/);
    await deposit(tenancyId, "adjustment_down", "500", { note: "Counted wrong", method: "" });
    expect(await depositHeld(db, owner.organizationId, tenancyId)).toBe(1450000n);
    expect((await listDepositTransactions(db, owner, tenancyId)).map((d) => [d.kind, d.amountPaise])).toEqual([
      ["received", 1500000n],
      ["adjustment", -50000n],
    ]);
  });

  it("MOVE-OUT: final prorated invoice, deductions, deposit applied to dues, refund; unit vacant; history kept", async () => {
    const { tenancyId, unitId } = await activeTenancy({ deposit: "15000" }, "2027-01-01");
    await deposit(tenancyId, "received", "15000");
    await pay(owner, tenancyId, "7500"); // Jan paid
    const today = "2027-02-20";
    await generateDueInvoices(db, owner, tenancyId, { today: "2027-02-01" }); // Feb (full month, unpaid)

    // Preview runs the real calculation but changes nothing.
    const preview = await getMoveOutPreview(db, owner, { tenancyId, moveOutDate: "2027-02-14" }, { today });
    expect(preview.duePaise).toBe(750000n); // Feb already billed in full
    expect(preview.depositHeldPaise).toBe(1500000n);
    expect((await invoicesOf(tenancyId)).filter((i) => i.status !== "void")).toHaveLength(2);

    await expect(
      moveOut(db, owner, moveOutSchema.parse({ tenancyId, moveOutDate: "2027-02-14", handoverComplete: true, deductions: [], applyDepositToDues: true }), { today }),
    ).rejects.toThrow(/Choose how the refund/);

    const res = await moveOut(
      db,
      owner,
      moveOutSchema.parse({
        tenancyId,
        moveOutDate: "2027-02-14",
        handoverComplete: true,
        notes: "Keys returned, wall needs paint",
        deductions: [{ description: "Painting the bedroom wall", amount: "1,000" }],
        applyDepositToDues: true,
        refundMethod: "upi",
        refundReference: "UTR123",
      }),
      { today },
    );
    expect(res).toMatchObject({ appliedToDuesPaise: "750000", deductionsPaise: "100000", refundPaise: 650000n, remainingDuePaise: 0n });

    const t = (await getTenancyDetail(db, owner, tenancyId)).tenancy;
    expect([t.status, t.movedOutOn, t.endDate]).toEqual(["moved_out", "2027-02-14", "2027-02-14"]);
    expect((await getAccessibleUnit(db, owner, unitId)).unit.status).toBe("vacant");
    expect(await depositHeld(db, owner.organizationId, tenancyId)).toBe(0n);
    expect((await listDepositTransactions(db, owner, tenancyId)).map((d) => [d.kind, d.amountPaise])).toEqual([
      ["received", 1500000n],
      ["deduction", -100000n],
      ["deduction", -750000n],
      ["refund", -650000n],
    ]);
    const invs = await invoicesOf(tenancyId);
    expect(invs.filter((i) => i.status !== "void").every((i) => i.status === "paid")).toBe(true);
    const depositReceipt = await getReceipt(db, owner, res.receiptId!);
    expect(depositReceipt.snapshot.method).toBe("Adjusted from security deposit");
    await expect(moveOut(db, owner, moveOutSchema.parse({ tenancyId, moveOutDate: "2027-02-14", handoverComplete: true }), { today })).rejects.toThrow(/current tenancy/);
  });

  it("prorates the last month when moving out before it was billed, and voids unpaid invoices after the move-out", async () => {
    const { tenancyId } = await activeTenancy({}, "2027-01-01");
    await generateDueInvoices(db, owner, tenancyId, { today: "2027-01-28" }); // Feb issued in advance
    const res = await moveOut(db, owner, moveOutSchema.parse({ tenancyId, moveOutDate: "2027-01-20", handoverComplete: true, applyDepositToDues: false }), {
      today: "2027-01-28",
    });
    expect(res.voided).toHaveLength(1);
    expect(res.remainingDuePaise).toBe(750000n); // January (full, billed earlier) is still owed
    const invs = await invoicesOf(tenancyId);
    expect(invs.map((i) => [i.periodStart, i.status])).toEqual([
      ["2027-01-01", "open"],
      ["2027-02-01", "void"],
    ]);
  });

  it("requires handover and a date that has passed", async () => {
    const { tenancyId } = await activeTenancy();
    expect(moveOutSchema.safeParse({ tenancyId, moveOutDate: TODAY, handoverComplete: false }).success).toBe(false);
    await expect(moveOut(db, owner, moveOutSchema.parse({ tenancyId, moveOutDate: "2027-02-01", handoverComplete: true }), { today: TODAY })).rejects.toThrow(
      /on or after the day/,
    );
  });
});

describe("settings", () => {
  it("lead days decide how early the next invoice is created", async () => {
    await db.update(organizationSettings).set({ invoiceLeadDays: 0 }).where(eq(organizationSettings.organizationId, owner.organizationId));
    const { tenancyId } = await activeTenancy();
    await runDailyBilling(db, { today: "2027-01-31", organizationId: owner.organizationId });
    expect(await invoicesOf(tenancyId)).toHaveLength(1);
    await runDailyBilling(db, { today: "2027-02-01", organizationId: owner.organizationId });
    expect(await invoicesOf(tenancyId)).toHaveLength(2);
    await db.update(organizationSettings).set({ invoiceLeadDays: 5 }).where(eq(organizationSettings.organizationId, owner.organizationId));
  });
});

