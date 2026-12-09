import { z } from "zod";
import { INDIAN_STATES } from "@/lib/india";
import { normalizeIndianMobile } from "@/lib/phone";

const optionalText = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v))
  .optional();

export const createOrganizationSchema = z.object({
  organizationName: z.string().trim().min(2, "Enter at least 2 characters").max(100),
  ownerName: z.string().trim().min(2, "Enter your full name").max(100),
  city: z.string().trim().min(2, "Enter a city").max(80),
  state: z.enum(INDIAN_STATES, { error: "Choose a state" }),
  contactPhone: z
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
    .optional(),
  contactEmail: optionalText.pipe(z.email("Enter a valid email").optional()),
});

export type CreateOrganizationInput = z.input<typeof createOrganizationSchema>;
export type CreateOrganizationData = z.output<typeof createOrganizationSchema>;

export const switchOrganizationSchema = z.object({ organizationId: z.uuid() });

/** Billing settings (M4): PAN printed on receipts, how early invoices are issued. */
export const billingSettingsSchema = z.object({
  landlordPan: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => v || undefined)
    .pipe(z.string().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, "Enter a valid PAN, like ABCDE1234F").optional()),
  invoiceLeadDays: z.coerce
    .number({ error: "Enter a number of days" })
    .int("Enter whole days")
    .min(0, "Use 0 to 28 days")
    .max(28, "Use 0 to 28 days"),
});
export type BillingSettingsData = z.output<typeof billingSettingsSchema>;

/** Reminder settings (M5, ADR-039): when automatic rent reminders go out. */
export const REMINDER_DAY_OPTIONS = [7, 5, 3, 2, 1, 0] as const;
export const reminderSettingsSchema = z.object({
  remindersEnabled: z.boolean(),
  reminderDaysBefore: z
    .array(z.coerce.number().int().min(0).max(15))
    .max(5, "Choose at most 5 days")
    .transform((v) => [...new Set(v)].sort((a, b) => b - a)),
  overdueReminderEveryDays: z.coerce.number({ error: "Enter a number of days" }).int("Enter whole days").min(1, "Use 1 to 30 days").max(30, "Use 1 to 30 days"),
  overdueReminderMax: z.coerce.number({ error: "Enter a number" }).int("Enter a whole number").min(0, "Use 0 to 10").max(10, "Use 0 to 10"),
});
export type ReminderSettingsData = z.output<typeof reminderSettingsSchema>;
