import { Badge } from "@/components/ui/badge";
import type { BusinessDate } from "@/lib/business-dates";
import { INVOICE_STATUS_LABELS, invoiceBadgeVariant, invoiceDisplayStatus, type InvoiceStatus } from "./status";

export function InvoiceStatusBadge({
  invoice,
  today,
}: {
  invoice: { status: InvoiceStatus; totalPaise: bigint; amountPaidPaise: bigint; dueDate: BusinessDate; graceDays: number };
  today: BusinessDate;
}) {
  const s = invoiceDisplayStatus(invoice, today);
  return <Badge variant={invoiceBadgeVariant(s)}>{INVOICE_STATUS_LABELS[s]}</Badge>;
}
