/**
 * Business dates are plain "YYYY-MM-DD" strings (Postgres `date`), never Date
 * objects, so time zones can't shift them. "Today" is today in India.
 */
export type BusinessDate = string;

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function isBusinessDate(s: unknown): s is BusinessDate {
  if (typeof s !== "string" || !ISO.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

/** Today's date in Asia/Kolkata. */
export function todayIST(now: Date = new Date()): BusinessDate {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function parts(d: BusinessDate): { y: number; m: number; d: number } {
  const [y, m, day] = d.split("-").map(Number) as [number, number, number];
  return { y, m, d: day };
}

export function fromParts(y: number, m: number, d: number): BusinessDate {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function addDays(date: BusinessDate, days: number): BusinessDate {
  const { y, m, d } = parts(date);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return fromParts(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Adds calendar months, clamping the day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(date: BusinessDate, months: number): BusinessDate {
  const { y, m, d } = parts(date);
  const idx = y * 12 + (m - 1) + months;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  return fromParts(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

/** Inclusive day count between two dates (same day = 1). */
export function daysBetweenInclusive(from: BusinessDate, to: BusinessDate): number {
  const a = parts(from);
  const b = parts(to);
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000) + 1;
}

export function endOfMonth(date: BusinessDate): BusinessDate {
  const { y, m } = parts(date);
  return fromParts(y, m, daysInMonth(y, m));
}

/** "08 Dec 2026", formatted from the parts so no time zone can shift the day. */
export function formatBusinessDate(date: BusinessDate | null | undefined): string {
  if (!date) return "—";
  const { y, m, d } = parts(date);
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1];
  return `${String(d).padStart(2, "0")} ${month} ${y}`;
}
