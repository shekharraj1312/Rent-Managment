import { z } from "zod";
import { BILLING_PERIODS, FIRST_PERIOD_RULES } from "@/lib/billing";
import { isBusinessDate } from "@/lib/business-dates";
import { MAX_FORM_PAISE, parseRupeesToPaise } from "@/lib/money";
import { optionalDecimal, optionalEmail, optionalInt, optionalRupees, optionalText, requiredInt } from "@/lib/validation";
import { normalizeIndianMobile } from "@/lib/phone";

const businessDate = (label: string) =>
  z.string({ error: `Choose the ${label}` }).trim().refine(isBusinessDate, `Choose a valid ${label}`);
const optionalBusinessDate = (label: string) =>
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

/** Commercial terms shared by create and draft edit (manifest §5.5). */
const termsFields = {
  startDate: businessDate("start date"),
  endDate: optionalBusinessDate("end date"),
  rent: requiredRupees("monthly rent"),
  maintenanceCharge: optionalRupees,
  deposit: optionalRupees,
  billingPeriod: z.enum(BILLING_PERIODS).default("calendar_month"),
  firstPeriodRule: z.enum(FIRST_PERIOD_RULES).default("prorate"),
  dueDay: requiredInt({ min: 1, max: 31, label: "a due day" }),
  graceDays: requiredInt({ min: 0, max: 60, label: "grace days" }),
  noticePeriodDays: requiredInt({ min: 0, max: 365, label: "a notice period in days" }),
  escalationPercent: optionalDecimal({ min: 0, max: 100, scale: 2, label: "escalation percentage" }),
  escalationEveryMonths: optionalInt({ min: 1, max: 120, label: "months" }),
  maintenanceArrangement: optionalText(500),
  agreementReference: optionalText(200),
  notes: optionalText(2000),
};

function checkTerms(v: { startDate: string; endDate?: string; escalationPercent?: string; escalationEveryMonths?: number }, ctx: z.RefinementCtx) {
  if (v.endDate && v.endDate < v.startDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "End date must be on or after the start date" });
  if (v.escalationPercent && !v.escalationEveryMonths) {
    ctx.addIssue({ code: "custom", path: ["escalationEveryMonths"], message: "Say how often the escalation applies" });
  }
}

export const termsSchema = z.object(termsFields).superRefine(checkTerms);
export type TermsData = z.output<typeof termsSchema>;

/** Flat renter fields so form errors map straight onto inputs. */
const renterChoice = {
  renterMode: z.enum(["existing", "new"]),
  renterId: z.string().optional(),
  newRenterName: z.string().trim().max(120).optional(),
  newRenterPhone: z.string().trim().optional(),
  newRenterEmail: optionalEmail,
};

export type RenterChoice =
  | { mode: "existing"; renterId: string }
  | { mode: "new"; fullName: string; phoneNumber: string; email?: string };

function toRenterChoice(
  v: { renterMode: "existing" | "new"; renterId?: string; newRenterName?: string; newRenterPhone?: string; newRenterEmail?: string },
  ctx: z.RefinementCtx,
): RenterChoice | undefined {
  if (v.renterMode === "existing") {
    if (!v.renterId || !z.uuid().safeParse(v.renterId).success) {
      ctx.addIssue({ code: "custom", path: ["renterId"], message: "Choose a renter" });
      return undefined;
    }
    return { mode: "existing", renterId: v.renterId };
  }
  const phone = v.newRenterPhone ? normalizeIndianMobile(v.newRenterPhone) : null;
  if (!v.newRenterName) ctx.addIssue({ code: "custom", path: ["newRenterName"], message: "Enter the renter's full name" });
  if (!phone) ctx.addIssue({ code: "custom", path: ["newRenterPhone"], message: "Enter a valid 10-digit Indian mobile number" });
  if (!v.newRenterName || !phone) return undefined;
  return { mode: "new", fullName: v.newRenterName, phoneNumber: phone, email: v.newRenterEmail };
}

export const createTenancySchema = z
  .object({ unitId: z.uuid({ error: "Choose a unit" }), ...termsFields, ...renterChoice, activate: z.boolean().default(false) })
  .superRefine(checkTerms)
  .transform((v, ctx) => {
    const renter = toRenterChoice(v, ctx);
    if (!renter) return z.NEVER;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropping the flat renter fields
    const { renterMode: _m, renterId: _r, newRenterName: _n, newRenterPhone: _p, newRenterEmail: _e, ...rest } = v;
    return { ...rest, renter };
  });
export type CreateTenancyInput = z.input<typeof createTenancySchema>;
export type CreateTenancyData = z.output<typeof createTenancySchema>;

export const updateDraftSchema = z.object({ tenancyId: z.uuid(), ...termsFields }).superRefine(checkTerms);

/** Fields that may change on a tenancy that is no longer a draft (not dates or rent). */
export const updateDetailsSchema = z
  .object({
    tenancyId: z.uuid(),
    dueDay: termsFields.dueDay,
    graceDays: termsFields.graceDays,
    noticePeriodDays: termsFields.noticePeriodDays,
    escalationPercent: termsFields.escalationPercent,
    escalationEveryMonths: termsFields.escalationEveryMonths,
    maintenanceArrangement: termsFields.maintenanceArrangement,
    agreementReference: termsFields.agreementReference,
    notes: termsFields.notes,
  })
  .superRefine((v, ctx) => {
    if (v.escalationPercent && !v.escalationEveryMonths) {
      ctx.addIssue({ code: "custom", path: ["escalationEveryMonths"], message: "Say how often the escalation applies" });
    }
  });

export const tenancyIdSchema = z.object({ tenancyId: z.uuid() });

export const giveNoticeSchema = z
  .object({
    tenancyId: z.uuid(),
    noticeGivenOn: businessDate("date notice was given"),
    moveOutDate: businessDate("move-out date"),
    givenBy: z.enum(["landlord", "renter"], { error: "Say who gave notice" }),
  })
  .superRefine((v, ctx) => {
    if (v.moveOutDate < v.noticeGivenOn) ctx.addIssue({ code: "custom", path: ["moveOutDate"], message: "Move-out can't be before the notice date" });
  });

export const renewSchema = z
  .object({
    tenancyId: z.uuid(),
    newEndDate: optionalBusinessDate("new end date"),
    newRent: optionalRupees,
    newMaintenanceCharge: optionalRupees,
    effectiveFrom: optionalBusinessDate("date the new rent starts"),
    note: optionalText(500),
  });

export const reviseRentSchema = z.object({
  tenancyId: z.uuid(),
  effectiveFrom: businessDate("date the new rent starts"),
  rent: requiredRupees("new monthly rent"),
  maintenanceCharge: optionalRupees,
  note: optionalText(500),
});

export const cancelSchema = z.object({
  tenancyId: z.uuid(),
  reason: z.string().trim().min(3, "Say why this tenancy is being cancelled").max(500),
});

export const addCoRenterSchema = z
  .object({ tenancyId: z.uuid(), ...renterChoice })
  .transform((v, ctx) => {
    const renter = toRenterChoice(v, ctx);
    if (!renter) return z.NEVER;
    return { tenancyId: v.tenancyId, renter };
  });

export const removeCoRenterSchema = z.object({ tenancyId: z.uuid(), renterId: z.uuid() });

export const listTenanciesQuerySchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  view: z.enum(["current", "draft", "past"]).optional().catch("current").default("current"),
  propertyId: z.uuid().optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).optional().catch(1).default(1),
});
export type ListTenanciesQuery = z.output<typeof listTenanciesQuerySchema>;
