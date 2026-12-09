import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3 } from "lucide-react";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { REPORT_TYPES, REPORTS } from "@/features/reports/definitions";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState, NoAccess } from "@/components/feedback/states";

export const metadata: Metadata = { title: "Reports" };

export default function ReportsPage() {
  return (
    <div className="max-w-3xl">
      <PageHeader title="Reports" description="Pick a report, set the dates, and download it as CSV for Excel or your CA." />
      <Suspense fallback={<LoadingState />}>
        <ReportList />
      </Suspense>
    </div>
  );
}

async function ReportList() {
  const ctx = await requirePageOrgContext();
  if (!can(ctx, "report:read")) return <NoAccess what="reports" />;
  return (
    <ul className="bg-card divide-y rounded-xl border">
      {REPORT_TYPES.map((t) => (
        <li key={t}>
          <Link href={`/reports/${t}`} className="hover:bg-accent flex items-center gap-3 px-4 py-3">
            <BarChart3 className="text-primary size-5 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{REPORTS[t].title}</span>
              <span className="text-muted-foreground block text-sm">{REPORTS[t].description}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
