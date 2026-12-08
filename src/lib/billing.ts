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

/* ------------------------------------------------------------------ */
/* Invoice periods (M4)                                                */
/* ------------------------------------------------------------------ */

export type BillingTerms = {
  startDate: BusinessDate;
  endDate: BusinessDate | null;
  /** Periods that start before this date are not billed (tenancies already running before RentEase). */
  billingStartsOn: BusinessDate | null;
  billingPeriod: BillingPeriod;
  firstPeriodRule: FirstPeriodRule;
  dueDay: number;
};

export type TermsVersion = { effectiveFrom: BusinessDate; rentPaise: bigint; maintenanceChargePaise: bigint };

export type PlannedLine = { kind: "rent" | "maintenance"; description: string; amountPaise: bigint; calculation: string | null };

export type PlannedPeriod = {
  periodStart: BusinessDate;
  periodEnd: BusinessDate;
  dueDate: BusinessDate;
  lines: PlannedLine[];
  totalPaise: bigint;
};

function latestOnOrBefore(terms: TermsVersion[], date: BusinessDate): TermsVersion | null {
  let hit: TermsVersion | null = null;
  for (const t of terms) if (t.effectiveFrom <= date && (!hit || t.effectiveFrom > hit.effectiveFrom)) hit = t;
  return hit ?? [...terms].sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? -1 : 1))[0] ?? null;
}

/** Raw period boundaries from the start date, ignoring billing-start and amounts. */
function* periodBounds(t: BillingTerms): Generator<{ start: BusinessDate; fullEnd: BusinessDate; index: number }> {
  let index = 0;
  let start = t.startDate;
  while (true) {
    const fullEnd = t.billingPeriod === "anniversary" ? addDays(addMonths(t.startDate, index + 1), -1) : endOfMonth(start);
    yield { start, fullEnd, index };
    index += 1;
    start = addDays(fullEnd, 1);
  }
}

/**
 * Every billable period whose start is on or before `upTo`, in order.
 * Rent comes from the terms in force on the period's first day (APPROACH §7).
 * A short first calendar month follows the tenancy's first-period rule; a
 * period cut short by the end date is always prorated.
 */
export function planPeriods(t: BillingTerms, terms: TermsVersion[], upTo: BusinessDate, limit = 240): PlannedPeriod[] {
  const out: PlannedPeriod[] = [];
  for (const { start, fullEnd, index } of periodBounds(t)) {
    if (start > upTo || out.length >= limit) break;
    if (t.endDate && start > t.endDate) break;
    const periodEnd = t.endDate && t.endDate < fullEnd ? t.endDate : fullEnd;
    if (t.billingStartsOn && start < t.billingStartsOn) continue;
    const version = latestOnOrBefore(terms, start);
    if (!version) break;

    // The share of a full period being billed.
    const { y, m } = parts(start);
    const den = t.billingPeriod === "anniversary" ? daysBetweenInclusive(start, fullEnd) : daysInMonth(y, m);
    const fullStart = t.billingPeriod === "anniversary" ? start : fromParts(y, m, 1);
    const days = daysBetweenInclusive(start, periodEnd);
    const isFull = start === fullStart && periodEnd === fullEnd;
    const shortFirst = index === 0 && t.billingPeriod === "calendar_month" && start !== fullStart;

    let ratio: { num: number; den: number } | null = isFull ? null : { num: days, den };
    if (shortFirst && periodEnd === fullEnd) {
      if (t.firstPeriodRule === "skip") continue;
      if (t.firstPeriodRule === "full") ratio = null;
    }

    const amount = (p: bigint) => (ratio ? prorate(p, ratio.num, ratio.den) : p);
    const calc = (label: string, p: bigint) => (ratio ? `${label} ${formatPaise(p)} × ${ratio.num} ÷ ${ratio.den} days` : null);
    const lines: PlannedLine[] = [
      { kind: "rent", description: "Rent", amountPaise: amount(version.rentPaise), calculation: calc("Rent", version.rentPaise) },
    ];
    if (version.maintenanceChargePaise > 0n) {
      lines.push({
        kind: "maintenance",
        description: "Maintenance charge",
        amountPaise: amount(version.maintenanceChargePaise),
        calculation: calc("Maintenance", version.maintenanceChargePaise),
      });
    }

    let dueDate: BusinessDate;
    if (t.billingPeriod === "anniversary") dueDate = start;
    else {
      const due = dueDateInMonth(y, m, t.dueDay);
      dueDate = due < start ? start : due;
    }
    out.push({ periodStart: start, periodEnd, dueDate, lines, totalPaise: lines.reduce((s, l) => s + l.amountPaise, 0n) });
  }
  return out;
}

/** ₹ amount without currency symbol grouping concerns, for calculation notes (en-IN grouping). */
export function formatPaise(p: bigint): string {
  const neg = p < 0n;
  const abs = neg ? -p : p;
  const rupees = abs / 100n;
  const paise = abs % 100n;
  const r = rupees.toString();
  const last3 = r.slice(-3);
  const rest = r.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  const grouped = rest ? `${rest},${last3}` : last3;
  return `${neg ? "-" : ""}₹${grouped}${paise ? `.${paise.toString().padStart(2, "0")}` : ""}`;
}

/* ------------------------------------------------------------------ */
/* Document numbers                                                    */
/* ------------------------------------------------------------------ */

/** "2026-27" for an April–March year; "2026" when the year starts in January. */
export function financialYearLabel(date: BusinessDate, startMonth: number): string {
  const { y, m } = parts(date);
  if (startMonth === 1) return String(y);
  const first = m >= startMonth ? y : y - 1;
  return `${first}-${String((first + 1) % 100).padStart(2, "0")}`;
}

export function formatDocumentNumber(prefix: "INV" | "RCPT", fy: string, n: number): string {
  return `${prefix}/${fy}/${String(n).padStart(6, "0")}`;
}

/* ------------------------------------------------------------------ */
/* Allocation                                                          */
/* ------------------------------------------------------------------ */

export type OpenInvoice = { id: string; balancePaise: bigint; dueDate: BusinessDate; periodStart: BusinessDate | null };

/**
 * Splits a payment across open invoices: the preferred invoice first, then
 * the oldest due. Whatever is left over becomes credit.
 */
export function allocateOldestFirst(amountPaise: bigint, invoices: OpenInvoice[], preferredId?: string) {
  const ordered = [...invoices]
    .filter((i) => i.balancePaise > 0n)
    .sort((a, b) => {
      if (a.id === preferredId) return -1;
      if (b.id === preferredId) return 1;
      return a.dueDate === b.dueDate ? ((a.periodStart ?? "") < (b.periodStart ?? "") ? -1 : 1) : a.dueDate < b.dueDate ? -1 : 1;
    });
  const allocations: { invoiceId: string; amountPaise: bigint }[] = [];
  let left = amountPaise;
  for (const inv of ordered) {
    if (left <= 0n) break;
    const take = inv.balancePaise < left ? inv.balancePaise : left;
    allocations.push({ invoiceId: inv.id, amountPaise: take });
    left -= take;
  }
  return { allocations, remainderPaise: left };
}
