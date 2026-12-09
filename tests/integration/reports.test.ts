import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { closeDb, db } from "@/server/db";
import type { OrgContext } from "@/server/permissions/context";
import { AccessDeniedError } from "@/server/permissions/errors";
import { createProperty, setPropertyAssignments } from "@/features/properties/service";
import { createUnit } from "@/features/units/service";
import { createTenancy } from "@/features/tenancies/service";
import { recordPayment } from "@/features/payments/service";
import { recordPaymentSchema } from "@/features/payments/validation";
import { recordDeposit } from "@/features/deposits/service";
import { recordDepositSchema } from "@/features/deposits/validation";
import { createExpense } from "@/features/expenses/service";
import { createExpenseSchema } from "@/features/expenses/validation";
import { REPORT_TYPES } from "@/features/reports/definitions";
import { csvCell, reportToCsv, runReport } from "@/features/reports/service";
import { reportQuerySchema } from "@/features/reports/validation";
import { addMember, createTestOrganization, createTestUser, orgContext, propertyInput, tenancyInput, unitInput } from "../support/factories";

vi.spyOn(console, "info").mockImplementation(() => {});
const TODAY = "2027-02-15";
const opts = { today: TODAY };
const Q = reportQuerySchema.parse({ from: "2027-01-01", to: "2027-02-28" });
let owner: OrgContext, pm: OrgContext, other: OrgContext, acct: OrgContext;
let propertyA: string, propertyB: string, pmMemberId: string;

beforeAll(async () => {
  const u = await createTestUser("Owner");
  const orgId = await createTestOrganization(u.id, "Reports Org");
  owner = await orgContext(u.id, orgId);
  const m = await createTestUser("PM");
  pmMemberId = await addMember(orgId, m.id, "property_manager");
  pm = await orgContext(m.id, orgId);
  const a = await createTestUser("Accountant");
  await addMember(orgId, a.id, "accountant");
  acct = await orgContext(a.id, orgId);
  const o = await createTestUser("Other");
  other = await orgContext(o.id, await createTestOrganization(o.id, "Other Org"));

  // Property A: tenancy from 1 Jan at ₹7,500 (two invoices), paid by UPI and cash, deposit ₹15,000, a ₹1,200 repair.
  propertyA = (await createProperty(db, owner, propertyInput())).propertyId;
  const unitA = (await createUnit(db, owner, propertyA, unitInput())).unitId;
  await createUnit(db, owner, propertyA, unitInput()); // vacant
  const { tenancyId } = await createTenancy(db, owner, tenancyInput(unitA, { activate: true, startDate: "2027-01-01" }), opts);
  const pay = (amount: string, method: string, paidOn: string) =>
    recordPayment(db, owner, recordPaymentSchema.parse({ tenancyId, amount, method, paidOn, idempotencyKey: randomUUID() }), opts);
  await pay("7500", "upi", "2027-01-06");
  await pay("2500", "cash", "2027-02-10");
  await recordDeposit(db, owner, recordDepositSchema.parse({ tenancyId, kind: "received", amount: "15000", method: "bank_transfer", occurredOn: "2027-01-01" }), opts);
  await createExpense(db, owner, createExpenseSchema.parse({ propertyId: propertyA, category: "plumbing", amount: "1200", expenseDate: "2027-02-01" }), opts);

  // Property B: an expense only (PM is not assigned there).
  propertyB = (await createProperty(db, owner, propertyInput())).propertyId;
  await createExpense(db, owner, createExpenseSchema.parse({ propertyId: propertyB, category: "property_tax", amount: "4000", expenseDate: "2027-01-20" }), opts);
  await setPropertyAssignments(db, owner, propertyA, [pmMemberId]);

  // Another organization's money must never show up.
  const op = (await createProperty(db, other, propertyInput())).propertyId;
  const ou = (await createUnit(db, other, op, unitInput())).unitId;
  const ot = await createTenancy(db, other, tenancyInput(ou, { activate: true, startDate: "2027-01-01" }), opts);
  await recordPayment(db, other, recordPaymentSchema.parse({ tenancyId: ot.tenancyId, amount: "99999", method: "cash", paidOn: "2027-01-05", idempotencyKey: randomUUID() }), opts);
});

afterAll(async () => {
  await closeDb();
});

describe("reports", () => {
  it("rent collection by month: billed and collected per month", async () => {
    const r = await runReport(db, owner, "collection", Q, opts);
    expect(r.rows.map((x) => [x.month, x.billed, x.collected])).toEqual([
      ["2027-01", 750000n, 750000n],
      ["2027-02", 750000n, 250000n],
    ]);
    expect(r.totals).toMatchObject({ billed: 1500000n, collected: 1000000n, payments: 2 });
  });

  it("outstanding, payment methods, expenses, income and deposits", async () => {
    const out = await runReport(db, owner, "outstanding", Q, opts);
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0]).toMatchObject({ balance: 500000n, renter: "Sunita Devi", days_overdue: 7 });

    const methods = await runReport(db, owner, "payment-methods", Q, opts);
    expect(methods.rows.map((x) => [x.method, x.amount])).toEqual([
      ["UPI (paid outside RentEase)", 750000n],
      ["Cash", 250000n],
    ]);

    const exp = await runReport(db, owner, "expenses", Q, opts);
    expect(exp.totals).toMatchObject({ amount: 520000n, entries: 2 });

    const pnl = await runReport(db, owner, "property-pnl", Q, opts);
    expect(pnl.totals).toMatchObject({ rent: 1000000n, expenses: 520000n, net: 480000n });

    const dep = await runReport(db, owner, "deposits", Q, opts);
    expect(dep.totals).toMatchObject({ received: 1500000n, held: 1500000n });
    // Deposits are not counted as income anywhere.
    expect(pnl.totals!.rent).toBe(1000000n);

    const occ = await runReport(db, owner, "occupancy", reportQuerySchema.parse({ propertyId: propertyA }), opts);
    expect(occ.rows[0]).toMatchObject({ units: 2, occupied: 1, vacant: 1, rate: 50 });
  });

  it("filters by date and property", async () => {
    const jan = await runReport(db, owner, "payment-methods", reportQuerySchema.parse({ from: "2027-01-01", to: "2027-01-31" }), opts);
    expect(jan.totals).toMatchObject({ amount: 750000n });
    const onlyB = await runReport(db, owner, "expenses", reportQuerySchema.parse({ from: "2027-01-01", to: "2027-02-28", propertyId: propertyB }), opts);
    expect(onlyB.totals).toMatchObject({ amount: 400000n });
    // Reversed from/to are swapped rather than giving an empty report.
    expect(reportQuerySchema.parse({ from: "2027-02-28", to: "2027-01-01" })).toMatchObject({ from: "2027-01-01", to: "2027-02-28" });
  });

  it("property managers see only assigned properties; other organizations see nothing", async () => {
    const exp = await runReport(db, pm, "expenses", Q, opts);
    expect(exp.totals).toMatchObject({ amount: 120000n });
    const pnl = await runReport(db, pm, "property-pnl", Q, opts);
    expect(pnl.rows.map((r) => r.property)).toHaveLength(1);
    // Asking for an unassigned property explicitly still returns nothing.
    const forced = await runReport(db, pm, "expenses", reportQuerySchema.parse({ ...Q, propertyId: propertyB }), opts);
    expect(forced.rows).toEqual([]);

    // The other organization sees only its own money: its ₹99,999 payment, no expenses, no deposits.
    for (const t of REPORT_TYPES) await runReport(db, other, t, Q, opts);
    expect((await runReport(db, other, "payment-methods", Q, opts)).totals).toMatchObject({ amount: 9999900n, payments: 1 });
    expect((await runReport(db, other, "expenses", Q, opts)).rows).toEqual([]);
    expect((await runReport(db, other, "deposits", Q, opts)).rows).toEqual([]);
    expect((await runReport(db, other, "occupancy", Q, opts)).totals).toMatchObject({ units: 1 });
    const otherForced = await runReport(db, other, "property-pnl", reportQuerySchema.parse({ ...Q, propertyId: propertyA }), opts);
    expect(otherForced.rows).toEqual([]);
  });

  it("requires report access", async () => {
    await expect(runReport(db, { ...acct, role: "member" as never }, "collection", Q, opts)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(runReport(db, acct, "collection", Q, opts)).resolves.toBeTruthy();
  });

  it("CSV: period, generation time, rupees, and spreadsheet-safe cells", async () => {
    const csv = reportToCsv(await runReport(db, owner, "collection", Q, opts));
    expect(csv.startsWith("﻿Rent collection by month\r\nPeriod,2027-01-01 to 2027-02-28\r\nGenerated,")).toBe(true);
    expect(csv).toContain("Month,Rent billed (INR),Collected (INR),Payments\r\n2027-01,7500.00,7500.00,1\r\n");
    expect(csvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+91 99999")).toBe("'+91 99999");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell(-5)).toBe("-5");
  });
});
