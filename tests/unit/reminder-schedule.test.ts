import { describe, expect, it } from "vitest";
import { reminderKindFor } from "@/features/notifications/schedule";

const schedule = { reminderDaysBefore: [5, 1, 0], overdueReminderEveryDays: 7, overdueReminderMax: 3 };
const due = { dueDate: "2027-01-05" };

describe("reminderKindFor", () => {
  it.each([
    ["2026-12-30", null],
    ["2026-12-31", "rent_due_soon"],
    ["2027-01-01", null],
    ["2027-01-04", "rent_due_soon"],
    ["2027-01-05", "rent_due_today"],
    ["2027-01-06", null],
    ["2027-01-11", null],
    ["2027-01-12", "rent_overdue"],
    ["2027-01-19", "rent_overdue"],
    ["2027-01-26", "rent_overdue"],
    ["2027-02-02", null], // past the maximum of 3
  ] as const)("%s → %s", (today, kind) => {
    expect(reminderKindFor(due, today, schedule)).toBe(kind);
  });

  it("follows the organization's settings, across month ends", () => {
    const s = { reminderDaysBefore: [3], overdueReminderEveryDays: 2, overdueReminderMax: 1 };
    expect(reminderKindFor({ dueDate: "2027-03-01" }, "2027-02-26", s)).toBe("rent_due_soon");
    expect(reminderKindFor({ dueDate: "2027-03-01" }, "2027-03-01", s)).toBeNull();
    expect(reminderKindFor({ dueDate: "2027-03-01" }, "2027-03-03", s)).toBe("rent_overdue");
    expect(reminderKindFor({ dueDate: "2027-03-01" }, "2027-03-05", s)).toBeNull();
  });
});
