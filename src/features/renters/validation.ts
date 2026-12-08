import { z } from "zod";
import { optionalEmail, optionalIndianMobile, optionalInt, optionalText, requiredIndianMobile, requiredText } from "@/lib/validation";
import { COMMUNICATION_PREFERENCES, VERIFICATION_STATUSES } from "./constants";

export const renterInputSchema = z
  .object({
    fullName: requiredText("the renter's full name", 120),
    phoneNumber: requiredIndianMobile,
    email: optionalEmail,
    address: optionalText(500),
    occupation: optionalText(120),
    occupants: optionalInt({ min: 1, max: 50, label: "the number of occupants" }),
    emergencyContactName: optionalText(120),
    emergencyContactPhone: optionalIndianMobile,
    emergencyContactConsent: z.boolean().optional().default(false),
    verificationStatus: z.enum(VERIFICATION_STATUSES).optional().default("not_verified"),
    verificationNotes: optionalText(1000),
    communicationPreference: z.enum(COMMUNICATION_PREFERENCES).optional().default("whatsapp"),
    communicationConsent: z.boolean().optional().default(false),
    notes: optionalText(2000),
  })
  .superRefine((v, ctx) => {
    if ((v.emergencyContactPhone || v.emergencyContactName) && !v.emergencyContactConsent) {
      ctx.addIssue({ code: "custom", path: ["emergencyContactConsent"], message: "Confirm the renter agreed to share this contact" });
    }
    if (v.communicationPreference === "email" && !v.email) {
      ctx.addIssue({ code: "custom", path: ["email"], message: "Add an email to send messages by email" });
    }
  });
export type RenterInput = z.input<typeof renterInputSchema>;
export type RenterData = z.output<typeof renterInputSchema>;

export const createRenterSchema = renterInputSchema;
export const updateRenterSchema = z.object({ renterId: z.uuid(), renter: renterInputSchema });
export const renterIdSchema = z.object({ renterId: z.uuid() });

export const listRentersQuerySchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  status: z.enum(["active", "archived"]).optional().catch("active").default("active"),
  page: z.coerce.number().int().min(1).max(10_000).optional().catch(1).default(1),
});
export type ListRentersQuery = z.output<typeof listRentersQuerySchema>;
