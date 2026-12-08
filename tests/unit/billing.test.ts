import { describe, expect, it } from "vitest";
import { dueDateInMonth, firstPeriodPreview, prorate } from "@/lib/billing";

describe("prorate", () => {
  it("rounds half-up to the paisa with integer maths", () => {
    expect(prorate(750000n, 12, 31)).toBe(290323n); // 7500 × 12/31 = 2903.2258…
    expect(prorate(100n, 1, 2)).toBe(50n);
    expect(prorate(1n, 1, 2)).toBe(1n); // 0.5 → 1
    expect(prorate(3n, 1, 2)).toBe(2n); // 1.5 → 2
  });
});

describe("dueDateInMonth", () => {
  it("clamps to the last day of short months", () => {
    expect(dueDateInMonth(2027, 2, 31)).toBe("2027-02-28");
    expect(dueDateInMonth(2027, 1, 5)).toBe("2027-01-05");
  });
});

describe("firstPeriodPreview", () => {
  const base = { rentPaise: 750000n, billingPeriod: "calendar_month" as const, dueDay: 5 };
  it("prorates a mid-month start and makes it due on the start date when the due day has passed", () => {
    const p = firstPeriodPreview({ ...base, startDate: "2027-01-20", firstPeriodRule: "prorate" });
    expect(p).toMatchObject({ periodEnd: "2027-01-31", amountPaise: 290323n, dueDate: "2027-01-20", proration: { days: 12, daysInMonth: 31 } });
  });
  it("uses the due day when it is after the start", () => {
    expect(firstPeriodPreview({ ...base, startDate: "2027-01-03", firstPeriodRule: "prorate", dueDay: 10 }).dueDate).toBe("2027-01-10");
  });
  it("full and skip rules", () => {
    expect(firstPeriodPreview({ ...base, startDate: "2027-01-20", firstPeriodRule: "full" }).amountPaise).toBe(750000n);
    expect(firstPeriodPreview({ ...base, startDate: "2027-01-20", firstPeriodRule: "skip" }).amountPaise).toBe(0n);
  });
  it("a start on the 1st is a full month", () => {
    expect(firstPeriodPreview({ ...base, startDate: "2027-02-01", firstPeriodRule: "prorate" })).toMatchObject({ amountPaise: 750000n, proration: null, periodEnd: "2027-02-28" });
  });
  it("anniversary periods run to the day before the same date next month", () => {
    expect(firstPeriodPreview({ ...base, billingPeriod: "anniversary", startDate: "2027-01-31", firstPeriodRule: "prorate" })).toMatchObject({
      periodEnd: "2027-02-27",
      amountPaise: 750000n,
    });
  });
});
