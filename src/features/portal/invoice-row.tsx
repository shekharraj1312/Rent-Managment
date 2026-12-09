import Link from "next/link";
import { InvoiceStatusBadge } from "@/features/invoices/invoice-status-badge";
import type { InvoiceStatus } from "@/features/invoices/status";
import { formatInr } from "@/lib/money";
import { formatBusinessDate, type BusinessDate } from "@/lib/business-dates";

export type PortalInvoiceRow = {
  id: string;
  number: string;
  status: InvoiceStatus;
  periodStart: string | null;
  periodEnd: string | null;
  dueDate: BusinessDate;
  graceDays: number;
  totalPaise: bigint;
  amountPaidPaise: bigint;
};

export function PortalInvoiceList({ rows, today }: { rows: PortalInvoiceRow[]; today: BusinessDate }) {
  return (
    <ul className="bg-card divide-y rounded-xl border">
      {rows.map((i) => {
        const balance = i.totalPaise - i.amountPaidPaise;
        return (
          <li key={i.id}>
            <Link href={`/portal/invoices/${i.id}`} className="hover:bg-accent flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  {i.periodStart && i.periodEnd ? `${formatBusinessDate(i.periodStart)} – ${formatBusinessDate(i.periodEnd)}` : `Invoice ${i.number}`}
                </span>
                <span className="text-muted-foreground block truncate text-sm">
                  Due {formatBusinessDate(i.dueDate)} · {i.number}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <span className="font-medium tabular-nums">{formatInr(i.status === "void" || balance <= 0n ? i.totalPaise : balance)}</span>
                <InvoiceStatusBadge invoice={i} today={today} />
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
