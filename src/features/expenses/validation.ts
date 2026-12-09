import { z } from "zod";
import { businessDate, requiredRupees } from "@/lib/validation";
import { EXPENSE_CATEGORIES } from "./categories";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters`)
    .optional()
    .transform((v) => v || undefined);

export const createExpenseSchema = z.object({
  propertyId: z.uuid({ error: "Choose the property" }),
  unitId: z
    .union([z.uuid(), z.literal("")])
    .optional()
    .transform((v) => v || undefined),
  category: z.enum(EXPENSE_CATEGORIES, { error: "Choose a category" }),
  amount: requiredRupees("amount"),
  expenseDate: businessDate("date"),
  payee: optionalText(120),
  description: optionalText(500),
  method: z
    .enum(["cash", "bank_transfer", "upi", "cheque", "other", ""])
    .optional()
    .transform((v) => v || undefined),
  reference: optionalText(100),
  maintenanceTicketId: z
    .union([z.uuid(), z.literal("")])
    .optional()
    .transform((v) => v || undefined),
});
export type CreateExpenseData = z.output<typeof createExpenseSchema>;

export const voidExpenseSchema = z.object({
  expenseId: z.uuid(),
  reason: z.string({ error: "Give a reason" }).trim().min(3, "Give a reason (at least 3 characters)").max(300),
});

export const listExpensesQuerySchema = z.object({
  propertyId: z.uuid().optional().catch(undefined),
  category: z.enum(EXPENSE_CATEGORIES).optional().catch(undefined),
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
  showVoid: z.enum(["1"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
export type ListExpensesQuery = z.output<typeof listExpensesQuerySchema>;
