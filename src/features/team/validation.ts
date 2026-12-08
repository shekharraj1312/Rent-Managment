import { z } from "zod";
import { normalizeIndianMobile } from "@/lib/phone";
import { ORG_ROLES } from "@/server/permissions/roles";

const role = z.enum(ORG_ROLES, { error: "Choose a role" });

/** One field accepts either a 10-digit Indian mobile or an email address. */
export const createInvitationSchema = z
  .object({ contact: z.string().trim().min(1, "Enter a mobile number or email").max(254), role })
  .transform((v, ctx) => {
    if (v.contact.includes("@")) {
      const email = z.email().safeParse(v.contact.toLowerCase());
      if (!email.success || email.data.endsWith(".invalid")) {
        ctx.addIssue({ code: "custom", path: ["contact"], message: "Enter a valid email address" });
        return z.NEVER;
      }
      return { kind: "email" as const, email: email.data, role: v.role };
    }
    const phone = normalizeIndianMobile(v.contact);
    if (!phone) {
      ctx.addIssue({ code: "custom", path: ["contact"], message: "Enter a valid 10-digit mobile number or an email" });
      return z.NEVER;
    }
    return { kind: "phone" as const, phoneNumber: phone, role: v.role };
  });
export type CreateInvitationInput = z.input<typeof createInvitationSchema>;
export type CreateInvitationData = z.output<typeof createInvitationSchema>;

export const invitationIdSchema = z.object({ invitationId: z.uuid() });
export const acceptInvitationSchema = z.object({ token: z.string().min(20).max(100) });
export const changeRoleSchema = z.object({ memberId: z.uuid(), role });
export const memberIdSchema = z.object({ memberId: z.uuid() });
export const memberStatusSchema = z.object({ memberId: z.uuid(), status: z.enum(["active", "suspended"]) });
