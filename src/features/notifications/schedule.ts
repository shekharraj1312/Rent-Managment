import { daysBetweenInclusive, type BusinessDate } from "@/lib/business-dates";
import type { ReminderKind } from "./templates";

/** Which automatic reminder (if any) an unpaid invoice gets on `today`. Pure; see ADR-039. */
export function reminderKindFor(
  invoice: { dueDate: BusinessDate },
  today: BusinessDate,
  schedule: { reminderDaysBefore: number[]; overdueReminderEveryDays: number; overdueReminderMax: number },
): Exclude<ReminderKind, "manual_reminder"> | null {
  if (today <= invoice.dueDate) {
    const daysBefore = today === invoice.dueDate ? 0 : daysBetweenInclusive(today, invoice.dueDate) - 1;
    if (!schedule.reminderDaysBefore.includes(daysBefore)) return null;
    return daysBefore === 0 ? "rent_due_today" : "rent_due_soon";
  }
  const daysLate = daysBetweenInclusive(invoice.dueDate, today) - 1;
  const n = daysLate / schedule.overdueReminderEveryDays;
  return Number.isInteger(n) && n >= 1 && n <= schedule.overdueReminderMax ? "rent_overdue" : null;
}
