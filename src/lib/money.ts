/**
 * Money helpers. Amounts are always integer paise (bigint). Never use floats.
 */

/** Largest amount we accept from a form: ₹10,00,00,000 (10 crore). */
export const MAX_FORM_PAISE = 10_000_000_000n;

/**
 * Parse a rupee amount typed by a user into paise, without floating point.
 * Accepts "12000", "12,000", "₹ 12,000.50", "1,20,000". Max 2 decimal places.
 * Returns null for anything else (negative, letters, 3+ decimals, empty).
 */
export function parseRupeesToPaise(input: string): bigint | null {
  const cleaned = input.replace(/[₹,\s]/g, "").replace(/^Rs\.?/i, "");
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!m) return null;
  const rupees = BigInt(m[1]!);
  const paise = BigInt((m[2] ?? "").padEnd(2, "0"));
  return rupees * 100n + paise;
}

/** Indian digit grouping: 1234567 -> "12,34,567". */
function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);
  return rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + last3;
}

/**
 * Format paise as INR: 1200000n -> "₹12,000"; 1200050n -> "₹12,000.50".
 * Paise are shown only when non-zero (or when `alwaysPaise`).
 */
export function formatInr(paise: bigint | number | string, opts: { alwaysPaise?: boolean } = {}): string {
  let v = BigInt(paise);
  const negative = v < 0n;
  if (negative) v = -v;
  const rupees = v / 100n;
  const p = v % 100n;
  const body = groupIndian(rupees.toString()) + (p !== 0n || opts.alwaysPaise ? "." + p.toString().padStart(2, "0") : "");
  return `${negative ? "-" : ""}₹${body}`;
}

/** Paise -> plain rupee string for form inputs: 1200050n -> "12000.50", 1200000n -> "12000". */
export function paiseToInputValue(paise: bigint | null | undefined): string {
  if (paise === null || paise === undefined) return "";
  const r = paise / 100n;
  const p = paise % 100n;
  return p === 0n ? r.toString() : `${r}.${p.toString().padStart(2, "0")}`;
}
