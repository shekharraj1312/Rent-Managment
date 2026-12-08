import { daysBetweenInclusive, daysInMonth, endOfMonth, fromParts, parts, addMonths, addDays, type BusinessDate } from "./business-dates";

export const BILLING_PERIODS = ["calendar_month", "anniversary"] as const;
export type BillingPeriod = (typeof BILLING_PERIODS)[number];
export const FIRST_PERIOD_RULES = ["prorate", "full", "skip"] as const;
export type FirstPeriodRule = (typeof FIRST_PERIOD_RULES)[number];

/** Due date in a month: the due day, clamped to the month's last day (APPROACH §7). */
export function dueDateInMonth(year: number, month: number, dueDay: number): BusinessDate {
  return fromParts(year, month, Math.min(dueDay, daysInMonth(year, month)));
}

/** amount × num ÷ den, rounded half-up to the paisa, in exact integer arithmetic. */
export function prorate(amountPaise: bigint, num: number, den: number): bigint {
  if (den <= 0) throw new Error("den must be positive");
  const n = BigInt(num);
  const d = BigInt(den);
  return (amountPaise * n * 2n + d) / (2n * d);
}

export type FirstPeriodPreview = {
  periodStart: BusinessDate;
  periodEnd: BusinessDate;
  /** Rent for the first period, or 0 when the partial month is skipped. */
  amountPaise: bigint;
  dueDate: BusinessDate;
  /** Set when the amount is a proportion of a month. */
  proration: { days: number; daysInMonth: number } | null;
  note: string;
};

/**
 * What the first bill will look like. The invoice generator (M4) uses the
 * same rules, so the preview shown when creating a tenancy is what is billed.
 */
export function firstPeriodPreview(args: {
  startDate: BusinessDate;
  rentPaise: bigint;
  billingPeriod: BillingPeriod;
  firstPeriodRule: FirstPeriodRule;
  dueDay: number;
}): FirstPeriodPreview {
  const { startDate, rentPaise, billingPeriod, firstPeriodRule, dueDay } = args;
  const s = parts(startDate);

  if (billingPeriod === "anniversary" || s.d === 1) {
    const periodEnd = billingPeriod === "anniversary" ? addDays(addMonths(startDate, 1), -1) : endOfMonth(startDate);
    return {
      periodStart: startDate,
      periodEnd,
      amountPaise: rentPaise,
      dueDate: startDate,
      proration: null,
      note: billingPeriod === "anniversary" ? "Full month from the start date." : "Full month.",
    };
  }

  const periodEnd = endOfMonth(startDate);
  const dim = daysInMonth(s.y, s.m);
  const days = daysBetweenInclusive(startDate, periodEnd);
  const due = dueDateInMonth(s.y, s.m, dueDay);
  const dueDate = due < startDate ? startDate : due;

  if (firstPeriodRule === "full") {
    return { periodStart: startDate, periodEnd, amountPaise: rentPaise, dueDate, proration: null, note: "Full month charged for the first, partial month." };
  }
  if (firstPeriodRule === "skip") {
    return { periodStart: startDate, periodEnd, amountPaise: 0n, dueDate, proration: null, note: "No rent for the first, partial month. Billing starts next month." };
  }
  return {
    periodStart: startDate,
    periodEnd,
    amountPaise: prorate(rentPaise, days, dim),
    dueDate,
    proration: { days, daysInMonth: dim },
    note: `${days} of ${dim} days.`,
  };
}
