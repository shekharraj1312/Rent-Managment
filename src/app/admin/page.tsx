import { Suspense } from "react";
import type { Metadata } from "next";
import { requirePagePlatformAdmin } from "@/server/auth/session";
import { db } from "@/server/db";
import { getPlatformMetrics, getSystemHealth, listAdminAudit } from "@/features/admin/service";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { formatDateTimeIN } from "@/lib/dates";

export const metadata: Metadata = { title: "Platform admin" };

const METRICS: [string, string][] = [
  ["organizations", "Organizations"],
  ["suspended_organizations", "Suspended organizations"],
  ["demo_organizations", "Demo organizations"],
  ["users", "Users"],
  ["new_users_30d", "New users (30 days)"],
  ["active_users_7d", "Active users (7 days)"],
  ["suspended_users", "Suspended users"],
  ["properties", "Properties"],
  ["units", "Units"],
  ["active_tenancies", "Active tenancies"],
  ["portal_renters", "Renters on the portal"],
  ["invoices_30d", "Invoices (30 days)"],
  ["payments_30d", "Payments recorded (30 days)"],
];

export default function AdminOverviewPage() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
      <PageHeader title="Platform overview" description="Counts and health only. Customer records are not shown here." />
      <Suspense fallback={<LoadingState />}>
        <Overview />
      </Suspense>
    </div>
  );
}

async function Overview() {
  const admin = await requirePagePlatformAdmin();
  const [m, health, audit] = await Promise.all([getPlatformMetrics(db, admin), getSystemHealth(db, admin), listAdminAudit(db, admin)]);
  return (
    <>
      <section aria-labelledby="metrics-h">
        <h2 id="metrics-h" className="mb-3 font-semibold">
          Metrics
        </h2>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {METRICS.map(([k, label]) => (
            <div key={k} className="bg-card rounded-xl border p-3" data-testid={`metric-${k}`}>
              <dt className="text-muted-foreground text-sm">{label}</dt>
              <dd className="text-2xl font-semibold tabular-nums">{m[k] ?? 0}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="notif-h">
        <h2 id="notif-h" className="mb-1 font-semibold">
          Notification delivery (7 days)
        </h2>
        <p className="text-muted-foreground mb-3 text-sm">
          {health.pending.n} pending
          {health.pending.oldest ? `, oldest from ${formatDateTimeIN(health.pending.oldest)}` : ""}.
        </p>
        {health.notifications.length === 0 ? (
          <p className="text-sm">No notifications in the last 7 days.</p>
        ) : (
          <div className="bg-card overflow-x-auto rounded-xl border">
            <table className="w-full text-sm">
              <thead className="text-muted-foreground text-left">
                <tr>
                  <th className="px-3 py-2 font-medium">Channel</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 text-right font-medium">Count</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {health.notifications.map((r) => (
                  <tr key={`${r.channel}-${r.status}`}>
                    <td className="px-3 py-2">{r.channel === "in_app" ? "In-app" : "Email"}</td>
                    <td className="px-3 py-2">
                      <Badge variant={r.status === "failed" ? "destructive" : r.status === "pending" ? "warning" : "secondary"}>{r.status}</Badge>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.n}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="jobs-h">
        <h2 id="jobs-h" className="mb-3 font-semibold">
          Background jobs
        </h2>
        {health.runs.length === 0 ? (
          <p className="text-sm">No job runs recorded yet.</p>
        ) : (
          <ul className="bg-card divide-y rounded-xl border text-sm">
            {health.runs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                <span className="font-medium">{r.job}</span>
                <Badge variant={r.status === "failed" ? "destructive" : r.status === "running" ? "warning" : "success"}>{r.status}</Badge>
                <span className="text-muted-foreground">{formatDateTimeIN(r.startedAt)}</span>
                <span className="text-muted-foreground min-w-0 basis-full truncate sm:basis-auto">
                  {Object.entries(r.summary)
                    .map(([k, v]) => `${k}: ${v}`)
                    .join(", ")}
                  {r.error ? ` · ${r.error}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="audit-h">
        <h2 id="audit-h" className="mb-3 font-semibold">
          Platform admin actions
        </h2>
        {audit.length === 0 ? (
          <p className="text-sm">No platform admin actions yet.</p>
        ) : (
          <ul className="bg-card divide-y rounded-xl border text-sm">
            {audit.map((r) => (
              <li key={r.id} className="grid gap-0.5 px-3 py-2">
                <span>
                  <span className="font-medium">{r.action}</span> by {r.actor ?? "system"} · {formatDateTimeIN(r.created_at)}
                </span>
                {r.reason && <span className="text-muted-foreground">Reason: {r.reason}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
