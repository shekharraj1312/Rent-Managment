import { z } from "zod";
import { businessDate, requiredRupees } from "@/lib/validation";

export const INVOICE_VIEWS = ["unpaid", "overdue", "paid", "void", "all"] as const;

export const listInvoicesQuerySchema = z.object({
  view: z.enum(INVOICE_VIEWS).catch("unpaid"),
  q: z.string().trim().max(100).optional().catch(undefined).transform((v) => v || undefined),
  propertyId: z.uuid().optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
export type ListInvoicesQuery = z.output<typeof listInvoicesQuerySchema>;

const reason = (label: string) => z.string({ error: `Give a ${label}` }).trim().min(3, `Give a ${label} (at least 3 characters)`).max(300);

export const adjustInvoiceSchema = z.object({
  invoiceId: z.uuid(),
  direction: z.enum(["charge", "credit"]),
  amount: requiredRupees("amount"),
  description: reason("reason"),
});

export const voidInvoiceSchema = z.object({ invoiceId: z.uuid(), reason: reason("reason") });

export const chargeInvoiceSchema = z.object({
  tenancyId: z.uuid(),
  description: reason("description"),
  amount: requiredRupees("amount"),
  dueDate: businessDate("due date"),
});

export const tenancyIdSchema = z.object({ tenancyId: z.uuid() });
