import { z } from "zod";
import { businessDate, optionalText, requiredRupees, requiredText } from "@/lib/validation";
import { MANUAL_PAYMENT_METHODS } from "@/features/invoices/status";

export const recordDepositSchema = z
  .object({
    tenancyId: z.uuid(),
    kind: z.enum(["received", "refund", "adjustment_up", "adjustment_down"]),
    amount: requiredRupees("amount"),
    method: z.enum(MANUAL_PAYMENT_METHODS).optional().or(z.literal("").transform(() => undefined)),
    occurredOn: businessDate("date"),
    reference: optionalText(100),
    note: optionalText(300),
  })
  .superRefine((v, ctx) => {
    if ((v.kind === "received" || v.kind === "refund") && !v.method) ctx.addIssue({ code: "custom", path: ["method"], message: "Choose how the money moved" });
    if (v.kind.startsWith("adjustment") && !v.note) ctx.addIssue({ code: "custom", path: ["note"], message: "Say why the deposit is being adjusted" });
  });
export type RecordDepositData = z.output<typeof recordDepositSchema>;

export const moveOutSchema = z
  .object({
    tenancyId: z.uuid(),
    moveOutDate: businessDate("move-out date"),
    handoverComplete: z.literal(true, { error: "Confirm the unit has been handed back" }),
    notes: optionalText(2000),
    deductions: z
      .array(z.object({ description: requiredText("what the deduction is for", 200), amount: requiredRupees("deduction amount") }))
      .max(10)
      .default([]),
    applyDepositToDues: z.boolean().default(true),
    refundMethod: z.enum(MANUAL_PAYMENT_METHODS).optional().or(z.literal("").transform(() => undefined)),
    refundReference: optionalText(100),
  });
export type MoveOutData = z.output<typeof moveOutSchema>;
export const moveOutPreviewSchema = z.object({ tenancyId: z.uuid(), moveOutDate: businessDate("move-out date") });
