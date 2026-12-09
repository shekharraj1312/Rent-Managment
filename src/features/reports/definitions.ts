/** Client-safe report catalogue (manifest §5.12). */
export const REPORT_TYPES = ["collection", "outstanding", "occupancy", "property-pnl", "payment-methods", "expiries", "expenses", "deposits"] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const REPORTS: Record<ReportType, { title: string; description: string; dated: boolean }> = {
  collection: { title: "Rent collection by month", description: "Rent billed and money collected each month.", dated: true },
  outstanding: { title: "Outstanding and overdue rent", description: "Unpaid invoices due in the period, oldest first.", dated: true },
  occupancy: { title: "Occupancy", description: "Occupied, vacant and other units per property, as of today.", dated: false },
  "property-pnl": { title: "Property income and expenses", description: "Rent collected, expenses and net cash flow per property. Deposits are not income.", dated: true },
  "payment-methods": { title: "Payment methods", description: "How renters paid: cash, UPI, bank transfer, cheque.", dated: true },
  expiries: { title: "Tenancy expiries and renewals", description: "Agreements ending or moving out in the period.", dated: true },
  expenses: { title: "Expense summary", description: "Expenses by category in the period.", dated: true },
  deposits: { title: "Deposit liability and settlement", description: "Deposits agreed, received, deducted, refunded and held at the end of the period, per tenancy.", dated: true },
};

export type ColumnKind = "text" | "money" | "int" | "date" | "percent";
export type ReportColumn = { key: string; label: string; kind: ColumnKind };
export type ReportCell = string | number | bigint | null;
export type ReportRow = Record<string, ReportCell>;
export type ReportResult = {
  type: ReportType;
  title: string;
  from: string | null;
  to: string | null;
  generatedAt: Date;
  columns: ReportColumn[];
  rows: ReportRow[];
  totals?: ReportRow;
  note?: string;
};

export function isReportType(v: string): v is ReportType {
  return (REPORT_TYPES as readonly string[]).includes(v);
}
