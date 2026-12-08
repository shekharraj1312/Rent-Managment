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
