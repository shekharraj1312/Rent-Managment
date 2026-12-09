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

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function below100(n: number): string {
  return n < 20 ? ONES[n]! : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`;
}
function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", r ? below100(r) : ""].filter(Boolean).join(" ");
}

/** Indian-system words for receipts: 750050n -> "Rupees Seven Thousand Five Hundred and Fifty Paise only". */
export function amountInWords(paise: bigint): string {
  if (paise < 0n) throw new Error("negative amount");
  let rupees = paise / 100n;
  const p = Number(paise % 100n);
  const parts: string[] = [];
  const crore = rupees / 10_000_000n;
  rupees %= 10_000_000n;
  if (crore > 0n) parts.push(`${crore > 999n ? crore.toString() : below1000(Number(crore))} Crore`);
  const lakh = Number(rupees / 100_000n);
  rupees %= 100_000n;
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  const thousand = Number(rupees / 1000n);
  rupees %= 1000n;
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  if (rupees > 0n) parts.push(below1000(Number(rupees)));
  const words = parts.join(" ") || "Zero";
  return `Rupees ${words}${p ? ` and ${below100(p)} Paise` : ""} only`;
}
