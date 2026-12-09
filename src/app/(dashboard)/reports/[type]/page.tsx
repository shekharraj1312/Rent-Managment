import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { isReportType, REPORTS } from "@/features/reports/definitions";
import { runReport } from "@/features/reports/service";
import { reportQuerySchema } from "@/features/reports/validation";
import { ReportTable } from "@/features/reports/report-table";
import { listPropertyOptions } from "@/features/properties/service";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState, NoAccess } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { formatBusinessDate } from "@/lib/business-dates";
import { formatDateTimeIN } from "@/lib/dates";

export const metadata: Metadata = { title: "Report" };

export default function ReportPage({ params, searchParams }: PageProps<"/reports/[type]">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <Report params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Report({ params, searchParams }: Pick<PageProps<"/reports/[type]">, "params" | "searchParams">) {
  const { type } = await params;
  if (!isReportType(type)) notFound();
  const ctx = await requirePageOrgContext();
  if (!can(ctx, "report:read")) return <NoAccess what="reports" />;
  const query = reportQuerySchema.parse(await searchParams);
  const [report, properties] = await Promise.all([runReport(db, ctx, type, query), listPropertyOptions(db, ctx, { includeArchived: true })]);
  const def = REPORTS[type];
  const qs = new URLSearchParams(Object.entries({ from: report.from, to: report.to, propertyId: query.propertyId }).filter((e): e is [string, string] => Boolean(e[1])));

  return (
    <div className="grid grid-cols-[minmax(0,1fr)]">
      <PageHeader
        title={def.title}
        back={{ href: "/reports", label: "Reports" }}
        description={def.description}
        actions={
          can(ctx, "report:export") && (
            <Button asChild variant="outline">
              <a href={`/api/reports/${type}/csv?${qs}`} download>
                <Download aria-hidden /> Download CSV
              </a>
            </Button>
          )
        }
      />
      <form method="get" className="mb-3 grid gap-2 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto]" aria-label="Report filters">
        {def.dated && (
          <>
            <label className="grid gap-1 text-sm">
              From
              <Input name="from" type="date" defaultValue={report.from ?? ""} />
            </label>
            <label className="grid gap-1 text-sm">
              To
              <Input name="to" type="date" defaultValue={report.to ?? ""} />
            </label>
          </>
        )}
        <label className="grid gap-1 text-sm">
          Property
          <NativeSelect name="propertyId" defaultValue={query.propertyId ?? ""}>
            <option value="">All properties</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </NativeSelect>
        </label>
        <Button type="submit" variant="secondary" className="self-end">
          Show
        </Button>
      </form>
      <p className="text-muted-foreground mb-3 text-sm" data-testid="report-period">
        {report.from && report.to ? `${formatBusinessDate(report.from)} – ${formatBusinessDate(report.to)}` : "As of today"} · Generated {formatDateTimeIN(report.generatedAt)}
      </p>
      <ReportTable report={report} />
      {report.note && <p className="text-muted-foreground mt-3 text-sm">{report.note}</p>}
    </div>
  );
}
