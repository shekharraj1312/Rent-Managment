import { describe, expect, it } from "vitest";
import { allocateOldestFirst, financialYearLabel, firstPeriodPreview, formatDocumentNumber, formatPaise, planPeriods, type BillingTerms } from "@/lib/billing";

const base: BillingTerms = {
  startDate: "2027-01-15",
  endDate: null,
  billingStartsOn: null,
  billingPeriod: "calendar_month",
  firstPeriodRule: "prorate",
  dueDay: 5,
};
const rent = [{ effectiveFrom: "2027-01-15", rentPaise: 750000n, maintenanceChargePaise: 0n }];

describe("planPeriods", () => {
  it("prorates a short first calendar month, then bills full months due on the due day", () => {
    const p = planPeriods(base, rent, "2027-03-01");
    expect(p.map((x) => [x.periodStart, x.periodEnd, x.dueDate, x.totalPaise])).toEqual([
      ["2027-01-15", "2027-01-31", "2027-01-15", 411290n], // 7500 × 17 ÷ 31 = 4112.90
      ["2027-02-01", "2027-02-28", "2027-02-05", 750000n],
      ["2027-03-01", "2027-03-31", "2027-03-05", 750000n],
    ]);
    expect(p[0]!.lines[0]!.calculation).toBe("Rent ₹7,500 × 17 ÷ 31 days");
    expect(p[1]!.lines[0]!.calculation).toBeNull();
  });

  it("matches the first-bill preview shown when the tenancy was created", () => {
    for (const firstPeriodRule of ["prorate", "full"] as const) {
      const preview = firstPeriodPreview({ startDate: base.startDate, rentPaise: 750000n, billingPeriod: "calendar_month", firstPeriodRule, dueDay: 5 });
      const first = planPeriods({ ...base, firstPeriodRule }, rent, "2027-01-31")[0]!;
      expect([first.totalPaise, first.dueDate, first.periodEnd]).toEqual([preview.amountPaise, preview.dueDate, preview.periodEnd]);
    }
  });

  it("skips the first partial month when asked, and charges it fully when asked", () => {
    expect(planPeriods({ ...base, firstPeriodRule: "skip" }, rent, "2027-02-01").map((x) => x.periodStart)).toEqual(["2027-02-01"]);
    expect(planPeriods({ ...base, firstPeriodRule: "full" }, rent, "2027-01-20")[0]!.totalPaise).toBe(750000n);
  });

  it("prorates the last period cut short by the end date and stops after it", () => {
    const p = planPeriods({ ...base, startDate: "2027-01-01", endDate: "2027-02-10" }, rent, "2027-12-31");
    expect(p.map((x) => [x.periodStart, x.periodEnd, x.totalPaise])).toEqual([
      ["2027-01-01", "2027-01-31", 750000n],
      ["2027-02-01", "2027-02-10", 267857n], // 7500 × 10 ÷ 28 = 2678.571… → 2678.57
    ]);
  });

  it("uses the rent in force on each period's first day", () => {
    const terms = [...rent, { effectiveFrom: "2027-03-01", rentPaise: 800000n, maintenanceChargePaise: 50000n }];
    const p = planPeriods(base, terms, "2027-03-01");
    expect(p[2]!.lines.map((l) => [l.kind, l.amountPaise])).toEqual([
      ["rent", 800000n],
      ["maintenance", 50000n],
    ]);
    expect(p[2]!.totalPaise).toBe(850000n);
  });

  it("bills anniversary periods from the start date, due on the first day", () => {
    const p = planPeriods({ ...base, billingPeriod: "anniversary", startDate: "2027-01-31" }, rent, "2027-03-31");
    expect(p.map((x) => [x.periodStart, x.periodEnd, x.dueDate])).toEqual([
      ["2027-01-31", "2027-02-27", "2027-01-31"],
      ["2027-02-28", "2027-03-30", "2027-02-28"],
      ["2027-03-31", "2027-04-29", "2027-03-31"],
    ]);
    expect(p.every((x) => x.totalPaise === 750000n)).toBe(true);
  });

  it("does not bill periods that start before billing starts (tenancy older than RentEase)", () => {
    const p = planPeriods({ ...base, startDate: "2025-06-10", billingStartsOn: "2027-01-01" }, rent.map((r) => ({ ...r, effectiveFrom: "2025-06-10" })), "2027-02-01");
    expect(p.map((x) => x.periodStart)).toEqual(["2027-01-01", "2027-02-01"]);
  });

  it("clamps the due day in short months", () => {
    const p = planPeriods({ ...base, startDate: "2027-02-01", dueDay: 31 }, rent, "2027-02-01");
    expect(p[0]!.dueDate).toBe("2027-02-28");
  });
});

describe("document numbers", () => {
  it("labels Indian financial years April to March", () => {
    expect(financialYearLabel("2027-03-31", 4)).toBe("2026-27");
    expect(financialYearLabel("2027-04-01", 4)).toBe("2027-28");
    expect(financialYearLabel("2099-12-01", 4)).toBe("2099-00");
    expect(financialYearLabel("2027-04-01", 1)).toBe("2027");
  });
  it("formats sequential numbers", () => {
    expect(formatDocumentNumber("INV", "2026-27", 42)).toBe("INV/2026-27/000042");
    expect(formatDocumentNumber("RCPT", "2026-27", 1)).toBe("RCPT/2026-27/000001");
  });
});

describe("allocateOldestFirst", () => {
  const invoices = [
    { id: "b", balancePaise: 500n, dueDate: "2027-02-05", periodStart: "2027-02-01" },
    { id: "a", balancePaise: 300n, dueDate: "2027-01-05", periodStart: "2027-01-01" },
    { id: "paid", balancePaise: 0n, dueDate: "2026-12-05", periodStart: "2026-12-01" },
  ];
  it("pays the oldest first and returns the remainder as credit", () => {
    expect(allocateOldestFirst(1000n, invoices)).toEqual({
      allocations: [
        { invoiceId: "a", amountPaise: 300n },
        { invoiceId: "b", amountPaise: 500n },
      ],
      remainderPaise: 200n,
    });
  });
  it("puts the preferred invoice first and supports partial payment", () => {
    expect(allocateOldestFirst(400n, invoices, "b")).toEqual({ allocations: [{ invoiceId: "b", amountPaise: 400n }], remainderPaise: 0n });
  });
});

describe("formatPaise", () => {
  it("groups the Indian way", () => {
    expect(formatPaise(12345678900n)).toBe("₹12,34,56,789");
    expect(formatPaise(411290n)).toBe("₹4,112.90");
  });
});

describe("amountInWords", async () => {
  const { amountInWords } = await import("@/lib/money");
  it("uses lakh and crore", () => {
    expect(amountInWords(750000n)).toBe("Rupees Seven Thousand Five Hundred only");
    expect(amountInWords(750050n)).toBe("Rupees Seven Thousand Five Hundred and Fifty Paise only");
    expect(amountInWords(12345678900n)).toBe("Rupees Twelve Crore Thirty Four Lakh Fifty Six Thousand Seven Hundred Eighty Nine only");
    expect(amountInWords(100n)).toBe("Rupees One only");
    expect(amountInWords(0n)).toBe("Rupees Zero only");
  });
});
