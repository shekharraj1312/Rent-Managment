import { z } from "zod";

export const claimPortalSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{20,100}$/, "This link is not valid.") });
export const renterIdSchema = z.object({ renterId: z.uuid() });

export const portalContactSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .optional()
    .transform((v) => v || undefined)
    .pipe(z.email("Enter a valid email").max(200).optional()),
  communicationPreference: z.enum(["whatsapp", "sms", "email", "none"], { error: "Choose how to be contacted" }),
});
export type PortalContactData = z.output<typeof portalContactSchema>;
