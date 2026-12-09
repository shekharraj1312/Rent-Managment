import { formatInr } from "@/lib/money";
import { formatBusinessDate } from "@/lib/business-dates";
import { cn } from "@/lib/utils";
import type { ReportColumn, ReportResult } from "./definitions";

function cell(c: ReportColumn, v: unknown) {
  if (v === null || v === undefined || v === "") return "—";
  switch (c.kind) {
    case "money":
      return formatInr(v as bigint);
    case "date":
      return formatBusinessDate(String(v));
    case "percent":
      return `${v}%`;
    default:
      return String(v);
  }
}

const numeric = (c: ReportColumn) => c.kind === "money" || c.kind === "int" || c.kind === "percent";

/** A report as a scrollable table (the table scrolls, never the page). */
export function ReportTable({ report }: { report: ReportResult }) {
  if (report.rows.length === 0) return <p className="text-muted-foreground bg-card rounded-xl border px-4 py-8 text-center text-sm">Nothing in this period.</p>;
  return (
    <div className="bg-card overflow-x-auto rounded-xl border">
      <table className="w-full text-sm">
        <caption className="sr-only">{report.title}</caption>
        <thead className="bg-muted/50 text-left">
          <tr>
            {report.columns.map((c) => (
              <th key={c.key} scope="col" className={cn("px-3 py-2 font-medium whitespace-nowrap", numeric(c) && "text-right")}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {report.rows.map((r, i) => (
            <tr key={i}>
              {report.columns.map((c) => (
                <td key={c.key} className={cn("px-3 py-2", numeric(c) ? "text-right whitespace-nowrap tabular-nums" : "min-w-24")}>
                  {cell(c, r[c.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {report.totals && (
          <tfoot className="border-t-2 font-semibold">
            <tr>
              {report.columns.map((c) => (
                <td key={c.key} className={cn("px-3 py-2", numeric(c) && "text-right whitespace-nowrap tabular-nums")} data-testid={`total-${c.key}`}>
                  {report.totals![c.key] === undefined ? "" : cell(c, report.totals![c.key])}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
