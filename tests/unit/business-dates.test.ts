import { describe, expect, it } from "vitest";
import { addDays, addMonths, daysBetweenInclusive, formatBusinessDate, isBusinessDate, todayIST } from "@/lib/business-dates";

describe("business dates", () => {
  it("today is computed in India time", () => {
    expect(todayIST(new Date("2026-12-08T19:00:00Z"))).toBe("2026-12-09"); // 00:30 IST
    expect(todayIST(new Date("2026-12-08T18:00:00Z"))).toBe("2026-12-08"); // 23:30 IST
  });
  it("validates real calendar dates", () => {
    expect(isBusinessDate("2028-02-29")).toBe(true);
    expect(isBusinessDate("2027-02-29")).toBe(false);
    expect(isBusinessDate("2026-13-01")).toBe(false);
    expect(isBusinessDate("8/12/2026")).toBe(false);
  });
  it("adds days and months with clamping", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2026-11-15", 14)).toBe("2028-01-15");
    expect(daysBetweenInclusive("2027-01-20", "2027-01-31")).toBe(12);
  });
  it("formats without time-zone drift", () => {
    expect(formatBusinessDate("2027-01-01")).toBe("01 Jan 2027");
    expect(formatBusinessDate(null)).toBe("—");
  });
});
