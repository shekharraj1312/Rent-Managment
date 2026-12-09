import { db } from "@/server/db";
import { requireOrgContext } from "@/server/auth/session";
import { isReportType } from "@/features/reports/definitions";
import { reportToCsv, runReport } from "@/features/reports/service";
import { reportQuerySchema } from "@/features/reports/validation";
import { logger } from "@/server/logger";
import { enforceRateLimit, RateLimitedError } from "@/server/rate-limit";
import { writeAudit } from "@/server/audit/audit";
import { getRequestMeta } from "@/server/request-meta";

/** CSV export of an organization report (`report:export`). Never cached. */
export async function GET(req: Request, { params }: RouteContext<"/api/reports/[type]/csv">) {
  const { type } = await params;
  if (!isReportType(type)) return new Response("Not found", { status: 404 });
  let ctx;
  try {
    ctx = await requireOrgContext("report:export");
  } catch {
    return new Response("Not found", { status: 404 });
  }
  try {
    await enforceRateLimit(db, "csvExport", ctx.userId);
  } catch (err) {
    if (err instanceof RateLimitedError) {
      return new Response(err.message, { status: 429, headers: { "Retry-After": String(err.retryAfterSeconds), "Cache-Control": "no-store" } });
    }
    throw err;
  }
  try {
    const query = reportQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
    const report = await runReport(db, ctx, type, query);
    // Exports carry the organization's financial data off the platform: record who took what.
    await writeAudit(db, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "report.exported",
      entityType: "report",
      entityId: type,
      metadata: { from: report.from, to: report.to, propertyId: query.propertyId ?? null, rows: report.rows.length },
      ...(await getRequestMeta()),
    });
    const name = `rentease-${type}-${report.from ?? "today"}-${report.to ?? ""}`.replace(/-$/, "");
    return new Response(reportToCsv(report), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}.csv"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    logger.error("report_csv_failed", { type, error: err instanceof Error ? err.message : String(err) });
    return new Response("Could not create the report. Try again.", { status: 500 });
  }
}
