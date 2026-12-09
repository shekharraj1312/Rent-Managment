import { z } from "zod";

const reason = z.string().trim().min(5, "Give a reason of at least 5 characters.").max(500);

export const suspendOrganizationSchema = z.object({ organizationId: z.uuid(), reason });
export const reactivateOrganizationSchema = z.object({ organizationId: z.uuid(), reason });
export const suspendUserSchema = z.object({ userId: z.uuid(), reason });
export const reactivateUserSchema = z.object({ userId: z.uuid(), reason });

export const adminListQuerySchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(1000).catch(1).default(1),
});
export type AdminListQuery = z.infer<typeof adminListQuerySchema>;
