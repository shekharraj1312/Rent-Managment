import { Suspense } from "react";
import type { Metadata } from "next";
import { CheckCircle2, Circle } from "lucide-react";
import Link from "next/link";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { getPortfolioSummary } from "@/features/properties/service";
import { countRenters } from "@/features/renters/service";
import { getTenancyOverview } from "@/features/tenancies/service";
import { getBillingOverview } from "@/features/invoices/service";
import { formatInr } from "@/lib/money";
import { sumExpenses } from "@/features/expenses/service";
import { countActiveTickets } from "@/features/maintenance/service";
import { todayIST } from "@/lib/business-dates";
import { LoadingState } from "@/components/feedback/states";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Dashboard" };

type ChecklistItem = { label: string; done: boolean; href?: string; soon?: string };

export default function DashboardPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  const ctx = await requirePageOrgContext();
  const today = todayIST();
  const [summary, renterCount, overview, billing, expensesThisMonth, tickets] = await Promise.all([
    getPortfolioSummary(db, ctx),
    can(ctx, "renter:read") ? countRenters(db, ctx) : Promise.resolve(0),
    can(ctx, "tenancy:read") ? getTenancyOverview(db, ctx) : Promise.resolve(null),
    can(ctx, "invoice:read") && can(ctx, "payment:read") ? getBillingOverview(db, ctx, { today }) : Promise.resolve(null),
    can(ctx, "expense:read") ? sumExpenses(db, ctx, `${today.slice(0, 8)}01`, today) : Promise.resolve(null),
    can(ctx, "maintenance:read") ? countActiveTickets(db, ctx) : Promise.resolve(null),
  ]);
  const canAddProperty = can(ctx, "property:create");
  // Checklist items light up as later milestones ship their features.
  const checklist: ChecklistItem[] = [
    { label: "Create your organization", done: true },
    { label: "Add your first property", done: summary.properties > 0, href: canAddProperty ? "/properties/new" : undefined },
    { label: "Add units (rooms, flats or shops)", done: summary.units > 0, href: "/properties" },
    { label: "Add a tenant", done: renterCount > 0, href: can(ctx, "renter:create") ? "/renters/new" : undefined },
    { label: "Start a tenancy and set the rent", done: (overview?.current ?? 0) > 0, href: can(ctx, "tenancy:create") ? "/tenancies/new" : undefined },
    { label: "Record your first rent payment", done: (billing?.paymentCount ?? 0) > 0, href: can(ctx, "payment:record") ? "/invoices" : undefined },
  ];
  const stats = [
    { label: "Properties", value: String(summary.properties) },
    { label: "Units", value: String(summary.units) },
    { label: "Occupied", value: summary.units ? `${summary.occupied} (${summary.occupancyRate}%)` : "0" },
    { label: "Vacant", value: String(summary.vacant) },
  ];
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Welcome</h1>
        <p className="text-muted-foreground">{ctx.organizationName}</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle as="h2">Getting started</CardTitle>
          <CardDescription>A few steps to start collecting rent with RentEase.</CardDescription>
        </CardHeader>
        <CardContent>
          <ol className="grid gap-3">
            {checklist.map((item) => (
              <li key={item.label} className="flex items-center gap-3">
                {item.done ? (
                  <CheckCircle2 className="text-success size-5 shrink-0" aria-label="Done" />
                ) : (
                  <Circle className="text-muted-foreground size-5 shrink-0" aria-label="Not done" />
                )}
                {!item.done && item.href ? (
                  <Link href={item.href} className="text-primary hover:underline">
                    {item.label}
                  </Link>
                ) : (
                  <span className={item.done ? "text-muted-foreground line-through" : ""}>{item.label}</span>
                )}
                {item.soon && <span className="bg-muted text-muted-foreground ml-auto shrink-0 rounded px-2 py-0.5 text-xs whitespace-nowrap">Coming soon</span>}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
      {overview && (overview.drafts > 0 || overview.movingOutSoon > 0 || overview.termsEndingSoon > 0) && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Needs attention</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2 text-sm">
              {overview.drafts > 0 && (
                <li>
                  <Link href="/tenancies?view=draft" className="text-primary hover:underline">
                    {overview.drafts} draft {overview.drafts === 1 ? "tenancy" : "tenancies"} not yet activated
                  </Link>
                </li>
              )}
              {overview.movingOutSoon > 0 && (
                <li>
                  <Link href="/tenancies" className="text-primary hover:underline">
                    {overview.movingOutSoon} {overview.movingOutSoon === 1 ? "renter" : "renters"} moving out within 30 days
                  </Link>
                </li>
              )}
              {overview.termsEndingSoon > 0 && (
                <li>
                  <Link href="/tenancies" className="text-primary hover:underline">
                    {overview.termsEndingSoon} {overview.termsEndingSoon === 1 ? "agreement ends" : "agreements end"} within 30 days: renew or record notice
                  </Link>
                </li>
              )}
            </ul>
          </CardContent>
        </Card>
      )}
      {billing && (
        <section aria-label="Rent" className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <MoneyCard label="To collect" value={formatInr(billing.outstandingPaise)} href="/invoices" />
          <MoneyCard
            label={billing.overdueCount ? `Overdue (${billing.overdueCount})` : "Overdue"}
            value={formatInr(billing.overduePaise)}
            href="/invoices?view=overdue"
            tone={billing.overduePaise > 0n ? "danger" : undefined}
          />
          <MoneyCard label="Collected this month" value={formatInr(billing.collectedThisMonthPaise)} href="/payments" />
          <MoneyCard label="Deposits held" value={formatInr(billing.depositsHeldPaise)} />
        </section>
      )}
      {(billing || expensesThisMonth !== null || tickets) && (
        <section aria-label="This month" className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {billing && <MoneyCard label="Rent due this month" value={formatInr(billing.billedThisMonthPaise)} href="/invoices?view=all" />}
          {expensesThisMonth !== null && <MoneyCard label="Expenses this month" value={formatInr(expensesThisMonth)} href="/expenses" />}
          {billing && expensesThisMonth !== null && (
            <MoneyCard
              label="Net this month"
              value={formatInr(billing.collectedThisMonthPaise - expensesThisMonth)}
              tone={billing.collectedThisMonthPaise < expensesThisMonth ? "danger" : undefined}
            />
          )}
          {tickets && (
            <MoneyCard
              label={tickets.urgent ? `Maintenance (${tickets.urgent} urgent)` : "Open maintenance"}
              value={String(tickets.active)}
              href="/maintenance"
              tone={tickets.urgent ? "danger" : undefined}
            />
          )}
        </section>
      )}
      <section aria-label="Summary" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map(({ label, value }) => (
          <Card key={label} className="gap-1 py-4">
            <CardContent className="px-4">
              <p className="text-muted-foreground text-sm">{label}</p>
              <p className="text-2xl font-semibold tabular-nums">{value}</p>
            </CardContent>
          </Card>
        ))}
      </section>
    </div>
  );
}

function MoneyCard({ label, value, href, tone }: { label: string; value: string; href?: string; tone?: "danger" }) {
  const body = (
    <CardContent className="px-4">
      <p className="text-muted-foreground text-sm">{label}</p>
      <p className={tone === "danger" ? "text-destructive text-2xl font-semibold tabular-nums" : "text-2xl font-semibold tabular-nums"}>{value}</p>
    </CardContent>
  );
  return (
    <Card className="gap-1 py-4">
      {href ? (
        <Link href={href} className="hover:underline">
          {body}
        </Link>
      ) : (
        body
      )}
    </Card>
  );
}
