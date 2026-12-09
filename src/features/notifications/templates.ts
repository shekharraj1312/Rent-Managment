import { formatInr } from "@/lib/money";
import { formatBusinessDate, type BusinessDate } from "@/lib/business-dates";

/*
 * Message text for notifications and wa.me shares. Plain, short, and
 * free of anything a renter shouldn't see (no internal notes, no other
 * renters' data). Kept client-safe so share buttons can use it too.
 */

export type ReminderKind = "rent_due_soon" | "rent_due_today" | "rent_overdue" | "manual_reminder";

export type InvoiceFacts = {
  organizationName: string;
  renterName: string;
  invoiceNumber: string;
  period: string | null;
  balancePaise: bigint;
  dueDate: BusinessDate;
  unitLabel: string;
};

export function reminderMessage(kind: ReminderKind, f: InvoiceFacts, portalUrl?: string) {
  const amount = formatInr(f.balancePaise);
  const due = formatBusinessDate(f.dueDate);
  const what = f.period ? `rent for ${f.period}` : `invoice ${f.invoiceNumber}`;
  const title =
    kind === "rent_due_today"
      ? `Rent due today: ${amount}`
      : kind === "rent_overdue"
        ? `Rent overdue: ${amount}`
        : kind === "rent_due_soon"
          ? `Rent due on ${due}: ${amount}`
          : `Rent reminder: ${amount}`;
  const lead =
    kind === "rent_due_today"
      ? `${amount} ${what} is due today.`
      : kind === "rent_overdue"
        ? `${amount} ${what} was due on ${due} and is still unpaid.`
        : `${amount} ${what} is due on ${due}.`;
  const body = `${lead} ${f.unitLabel}. Invoice ${f.invoiceNumber}.`;
  const text = [
    `Namaste ${f.renterName},`,
    "",
    `${lead}`,
    `${f.unitLabel} · Invoice ${f.invoiceNumber}`,
    "",
    "If you have already paid, please ignore this message.",
    portalUrl ? `See your invoices and receipts: ${portalUrl}` : null,
    "",
    `— ${f.organizationName}`,
  ]
    .filter((l) => l !== null)
    .join("\n");
  return { title, body, emailSubject: `${title} · ${f.organizationName}`, text };
}

export function receiptMessage(f: { organizationName: string; renterName: string; amountPaise: bigint; receiptNumber: string; paidOn: BusinessDate; unitLabel: string }, receiptUrl?: string) {
  const amount = formatInr(f.amountPaise);
  const title = `Payment received: ${amount}`;
  const body = `${f.organizationName} recorded ${amount} received on ${formatBusinessDate(f.paidOn)}. Receipt ${f.receiptNumber}.`;
  const text = [
    `Namaste ${f.renterName},`,
    "",
    `We have received ${amount} on ${formatBusinessDate(f.paidOn)} for ${f.unitLabel}.`,
    `Receipt ${f.receiptNumber}.`,
    receiptUrl ? `View or download it: ${receiptUrl}` : null,
    "",
    `— ${f.organizationName}`,
  ]
    .filter((l) => l !== null)
    .join("\n");
  return { title, body, emailSubject: `Receipt ${f.receiptNumber} · ${f.organizationName}`, text };
}

export function portalInviteMessage(f: { organizationName: string; renterName: string }, url: string) {
  return [
    `Namaste ${f.renterName},`,
    "",
    `${f.organizationName} has added you to RentEase. See your rent, invoices and receipts, and raise repair requests, from your phone:`,
    url,
    "",
    "Sign in with this mobile number; you'll get a code on WhatsApp. The link works once, for 7 days.",
  ].join("\n");
}
