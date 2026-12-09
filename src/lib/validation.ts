import { z } from "zod";
import { MAX_FORM_PAISE, parseRupeesToPaise } from "@/lib/money";
import { normalizeIndianMobile } from "@/lib/phone";
import { isBusinessDate } from "@/lib/business-dates";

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

export const requiredIndianMobile = z
  .string({ error: "Enter a mobile number" })
  .trim()
  .min(1, "Enter a mobile number")
  .transform((v, ctx) => {
    const n = normalizeIndianMobile(v);
    if (!n) {
      ctx.addIssue({ code: "custom", message: "Enter a valid 10-digit Indian mobile number" });
      return z.NEVER;
    }
    return n;
  });

export const optionalEmail = z
  .string()
  .trim()
  .toLowerCase()
  .optional()
  .transform((v, ctx) => {
    if (v === undefined || v === "") return undefined;
    if (!z.email().safeParse(v).success) {
      ctx.addIssue({ code: "custom", message: "Enter a valid email address" });
      return z.NEVER;
    }
    return v;
  });

/** Optional whole number in a range, from a form string. */
export const optionalInt = (opts: { min: number; max: number; label: string }) =>
  z
    .union([z.string(), z.number()])
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v === "") return undefined;
      const n = typeof v === "number" ? v : Number(v.trim());
      if (!Number.isInteger(n) || n < opts.min || n > opts.max) {
        ctx.addIssue({ code: "custom", message: `Enter ${opts.label} between ${opts.min} and ${opts.max}` });
        return z.NEVER;
      }
      return n;
    });

/** Required whole number in a range, from a form string. */
export const requiredInt = (opts: { min: number; max: number; label: string }) =>
  z.union([z.string(), z.number()]).transform((v, ctx) => {
    const n = typeof v === "number" ? v : v.trim() === "" ? NaN : Number(v.trim());
    if (!Number.isInteger(n) || n < opts.min || n > opts.max) {
      ctx.addIssue({ code: "custom", message: `Enter ${opts.label} between ${opts.min} and ${opts.max}` });
      return z.NEVER;
    }
    return n;
  });

/** "YYYY-MM-DD" business dates (no time zone). */
export const businessDate = (label: string) =>
  z.string({ error: `Choose the ${label}` }).trim().refine(isBusinessDate, `Choose a valid ${label}`);
export const optionalBusinessDate = (label: string) =>
  z
    .string()
    .trim()
    .optional()
    .transform((v) => (v === "" ? undefined : v))
    .refine((v) => v === undefined || isBusinessDate(v), `Choose a valid ${label}`);

export const requiredRupees = (label: string) =>
  z
    .string({ error: `Enter the ${label}` })
    .trim()
    .transform((v, ctx) => {
      const p = v === "" ? null : parseRupeesToPaise(v);
      if (p === null || p <= 0n) {
        ctx.addIssue({ code: "custom", message: `Enter the ${label}, e.g. 7500` });
        return z.NEVER;
      }
      if (p > MAX_FORM_PAISE) {
        ctx.addIssue({ code: "custom", message: "Amount is too large" });
        return z.NEVER;
      }
      return p;
    });

