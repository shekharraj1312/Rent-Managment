import { z } from "zod";
import { businessDate, optionalText, requiredRupees } from "@/lib/validation";
import { MANUAL_PAYMENT_METHODS } from "@/features/invoices/status";

export const recordPaymentSchema = z.object({
  tenancyId: z.uuid(),
  /** Pay this invoice first; the rest goes to the oldest dues, then credit. */
  invoiceId: z.uuid().optional().or(z.literal("").transform(() => undefined)),
  amount: requiredRupees("amount received"),
  method: z.enum(MANUAL_PAYMENT_METHODS, { error: "Choose how it was paid" }),
  paidOn: businessDate("date received"),
  reference: optionalText(100),
  notes: optionalText(500),
  idempotencyKey: z.uuid(),
});
export type RecordPaymentData = z.output<typeof recordPaymentSchema>;

export const reversePaymentSchema = z.object({
  paymentId: z.uuid(),
  reason: z.string({ error: "Give a reason" }).trim().min(3, "Give a reason (at least 3 characters)").max(300),
});

export const listPaymentsQuerySchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined).transform((v) => v || undefined),
  propertyId: z.uuid().optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
export type ListPaymentsQuery = z.output<typeof listPaymentsQuerySchema>;
