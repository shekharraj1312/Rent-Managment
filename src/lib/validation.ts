import { z } from "zod";
import { MAX_FORM_PAISE, parseRupeesToPaise } from "@/lib/money";
import { normalizeIndianMobile } from "@/lib/phone";

/** Trimmed optional text: "" -> undefined. */
export const optionalText = (max = 500) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v === "" || v === undefined ? undefined : v));

export const requiredText = (label: string, max = 200) =>
  z.string({ error: `Enter ${label}` }).trim().min(1, `Enter ${label}`).max(max);

/** Optional rupee amount typed by the user -> bigint paise. */
export const optionalRupees = z
  .string()
  .trim()
  .optional()
  .transform((v, ctx) => {
    if (v === undefined || v === "") return undefined;
    const paise = parseRupeesToPaise(v);
    if (paise === null) {
      ctx.addIssue({ code: "custom", message: "Enter an amount like 12000 or 12,000.50" });
      return z.NEVER;
    }
    if (paise > MAX_FORM_PAISE) {
      ctx.addIssue({ code: "custom", message: "Amount is too large" });
      return z.NEVER;
    }
    return paise;
  })
  .optional();

export const optionalIndianMobile = z
  .string()
  .trim()
  .optional()
  .transform((v, ctx) => {
    if (v === undefined || v === "") return undefined;
    const n = normalizeIndianMobile(v);
    if (!n) {
      ctx.addIssue({ code: "custom", message: "Enter a valid 10-digit Indian mobile number" });
      return z.NEVER;
    }
    return n;
  })
  .optional();

export const pinCode = z
  .string()
  .trim()
  .regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit PIN code");

/** Optional decimal (e.g. latitude, area) kept as a string for numeric columns. */
export const optionalDecimal = (opts: { min: number; max: number; scale: number; label: string }) =>
  z
    .string()
    .trim()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v === "") return undefined;
      const re = new RegExp(`^-?\\d{1,7}(\\.\\d{1,${opts.scale}})?$`);
      const n = Number(v);
      if (!re.test(v) || Number.isNaN(n) || n < opts.min || n > opts.max) {
        ctx.addIssue({ code: "custom", message: `Enter a valid ${opts.label}` });
        return z.NEVER;
      }
      return v;
    })
    .optional();

export const uuidParam = z.uuid();
