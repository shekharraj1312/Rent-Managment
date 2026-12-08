import { parsePhoneNumberFromString } from "libphonenumber-js/min";

/**
 * Normalise an Indian mobile number to E.164 (+91XXXXXXXXXX).
 * Accepts "98765 43210", "+91 98765-43210", "09876543210".
 * Returns null for anything that is not a valid Indian mobile number.
 */
export function normalizeIndianMobile(input: string): string | null {
  const cleaned = input.trim();
  if (!cleaned) return null;
  const parsed = parsePhoneNumberFromString(cleaned, "IN");
  if (!parsed || parsed.country !== "IN" || !parsed.isValid()) return null;
  const type = parsed.getType();
  if (type !== undefined && type !== "MOBILE" && type !== "FIXED_LINE_OR_MOBILE") return null;
  // Indian mobile numbers are 10 digits starting 6-9.
  if (!/^[6-9]\d{9}$/.test(parsed.nationalNumber)) return null;
  return parsed.number;
}

/** "+919876543210" -> "+91 98765 43210" */
export function formatIndianMobile(e164: string): string {
  const m = /^\+91(\d{5})(\d{5})$/.exec(e164);
  return m ? `+91 ${m[1]} ${m[2]}` : e164;
}

/** "+919876543210" -> "+91 ••••• •3210" for logs and confirmations. */
export function maskMobile(e164: string): string {
  return e164.length >= 4 ? `${e164.slice(0, 3)} ••••• •${e164.slice(-4)}` : "••••";
}
