import { addDays, type BusinessDate } from "@/lib/business-dates";

export type InvoiceStatus = "draft" | "open" | "partially_paid" | "paid" | "void";
export const INVOICE_STATUS_LABELS: Record<InvoiceStatus | "overdue", string> = {
  draft: "Draft",
  open: "Unpaid",
  partially_paid: "Partly paid",
  paid: "Paid",
  void: "Void",
  overdue: "Overdue",
};

/** Overdue is derived, never stored (APPROACH §7): something owed, and past due date plus grace days, in India. */
export function isOverdue(i: { status: InvoiceStatus; totalPaise: bigint; amountPaidPaise: bigint; dueDate: BusinessDate; graceDays: number }, today: BusinessDate) {
  return (i.status === "open" || i.status === "partially_paid") && i.totalPaise > i.amountPaidPaise && today > addDays(i.dueDate, i.graceDays);
}

export function invoiceDisplayStatus(i: Parameters<typeof isOverdue>[0], today: BusinessDate): InvoiceStatus | "overdue" {
  return isOverdue(i, today) ? "overdue" : i.status;
}

export function invoiceBadgeVariant(s: InvoiceStatus | "overdue"): "default" | "secondary" | "success" | "warning" | "destructive" | "outline" {
  switch (s) {
    case "paid":
      return "success";
    case "overdue":
      return "destructive";
    case "partially_paid":
      return "warning";
    case "void":
      return "outline";
    default:
      return "secondary";
  }
}

export const PAYMENT_METHOD_LABELS = {
  cash: "Cash",
  bank_transfer: "Bank transfer (NEFT/IMPS)",
  upi: "UPI (paid outside RentEase)",
  cheque: "Cheque",
  payment_gateway: "Online payment",
  deposit: "Adjusted from security deposit",
  other: "Other",
} as const;
export type PaymentMethod = keyof typeof PAYMENT_METHOD_LABELS;
/** Methods a person can pick when recording a payment by hand. */
export const MANUAL_PAYMENT_METHODS = ["cash", "upi", "bank_transfer", "cheque", "other"] as const satisfies readonly PaymentMethod[];
