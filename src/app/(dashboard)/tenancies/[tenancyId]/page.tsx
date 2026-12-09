import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { getTenancyDetail } from "@/features/tenancies/service";
import { listRenterOptions } from "@/features/renters/service";
import { TenancyStatusBadge } from "@/features/tenancies/tenancy-status-badge";
import { ActivateButton, CoRenters, TenancyActions } from "@/features/tenancies/lifecycle";
import { termsOn } from "@/features/tenancies/status";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatInr } from "@/lib/money";
import { formatDateIN } from "@/lib/dates";
import { formatBusinessDate, todayIST } from "@/lib/business-dates";
import { uuidParam } from "@/lib/validation";
import { Alert } from "@/components/ui/alert";
import { TenancyMoney } from "./money";

export const metadata: Metadata = { title: "Tenancy" };

const EVENT_LABELS: Record<string, string> = {
  created: "Created",
  draft_updated: "Draft edited",
  activated: "Activated",
  started: "Tenancy started",
  details_updated: "Details edited",
  notice_given: "Notice recorded",
  notice_withdrawn: "Notice withdrawn",
  renewed: "Renewed",
  rent_revised: "Rent changed",
  cancelled: "Cancelled",
  renter_added: "Co-renter added",
  renter_removed: "Co-renter removed",
  moved_out: "Moved out",
};

const BILLING_LABELS = { calendar_month: "Calendar month (1st to month end)", anniversary: "From the start date each month" } as const;
const REASON_LABELS = { initial: "Initial", renewal: "Renewal", revision: "Revision" } as const;

export default function TenancyPage({ params, searchParams }: PageProps<"/tenancies/[tenancyId]">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <TenancyDetail params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function TenancyDetail({ params, searchParams }: Pick<PageProps<"/tenancies/[tenancyId]">, "params" | "searchParams">) {
  const [{ tenancyId }, sp] = await Promise.all([params, searchParams]);
  if (!uuidParam.safeParse(tenancyId).success) notFound();
  const ctx = await requirePageOrgContext();
  const detail = await getTenancyDetail(db, ctx, tenancyId).catch(() => null);
  if (!detail) notFound();
  const { tenancy: t, place, renters, terms, events } = detail;
  const today = todayIST();
  const current = termsOn(terms, today) ?? terms[0];
  const isDraft = t.status === "draft" || t.status === "pending_approval";
  const live = ["scheduled", "active", "notice_given"].includes(t.status);
  const canUpdate = can(ctx, "tenancy:update");
  const renterOptions = canUpdate && (isDraft || live) ? await listRenterOptions(db, ctx) : [];
  const primary = renters.find((r) => r.isPrimary);

  const facts: [string, string][] = [
    ["Unit", `${place.propertyName} · ${place.unitName}`],
    ["Term", `${formatBusinessDate(t.startDate)} – ${t.endDate ? formatBusinessDate(t.endDate) : "ongoing"}`],
    ["Rent now", current ? `${formatInr(current.rentPaise)} / month` : "—"],
    ["Maintenance charge", current?.maintenanceChargePaise ? `${formatInr(current.maintenanceChargePaise)} / month` : "—"],
    ["Deposit agreed", t.depositAgreedPaise != null ? formatInr(t.depositAgreedPaise) : "—"],
    ["Billing", BILLING_LABELS[t.billingPeriod]],
    ["Rent due", `Day ${t.dueDay}, ${t.graceDays} grace days`],
    ["Notice period", `${t.noticePeriodDays} days`],
    ["Rent increase", t.escalationPercent ? `${Number(t.escalationPercent)}% every ${t.escalationEveryMonths} months` : "—"],
    ["Maintenance arrangement", t.maintenanceArrangement ?? "—"],
    ["Agreement reference", t.agreementReference ?? "—"],
  ];
  if (t.noticeGivenOn) facts.push(["Notice", `Given by ${t.noticeGivenBy === "landlord" ? "landlord" : "renter"} on ${formatBusinessDate(t.noticeGivenOn)}`]);
  if (t.cancelReason) facts.push(["Cancelled", t.cancelReason]);
  if (t.movedOutOn) facts.push(["Moved out", formatBusinessDate(t.movedOutOn)]);
  if (t.moveOutNotes) facts.push(["Move-out notes", t.moveOutNotes]);

  return (
    <div className="grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title={primary?.fullName ?? "Tenancy"}
        back={{ href: "/tenancies", label: "Tenancies" }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <TenancyStatusBadge tenancy={t} today={today} />
            <Link href={`/units/${t.unitId}`} className="hover:underline">
              {place.propertyName} · {place.unitName}
            </Link>
          </span>
        }
        actions={
          canUpdate &&
          (isDraft || live) && (
            <Button asChild variant="outline">
              <Link href={`/tenancies/${t.id}/edit`}>
                <Pencil aria-hidden /> Edit
              </Link>
            </Button>
          )
        }
      />

      {sp.movedOut === "1" && t.status === "moved_out" && (
        <Alert variant="success" role="status">
          Move-out recorded. The unit is now vacant.
        </Alert>
      )}

      {isDraft && can(ctx, "tenancy:activate") && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Ready to start?</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <p className="text-muted-foreground text-sm">
              Activating checks the unit is free for these dates.{" "}
              {t.startDate > today ? "The unit shows as reserved until the start date." : "The unit becomes occupied."}
            </p>
            <ActivateButton tenancyId={t.id} futureStart={t.startDate > today} />
          </CardContent>
        </Card>
      )}

      {(isDraft || live) && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Actions</CardTitle>
          </CardHeader>
          <CardContent>
            <TenancyActions
              tenancyId={t.id}
              status={t.status}
              endDate={t.endDate}
              today={today}
              currentRent={current ? String(current.rentPaise / 100n) : ""}
              escalationPercent={t.escalationPercent}
              canMoveOut={can(ctx, "tenancy:move_out")}
              canUpdate={canUpdate}
              canCancel={can(ctx, "tenancy:activate")}
            />
          </CardContent>
        </Card>
      )}

      <TenancyMoney ctx={ctx} tenancy={t} today={today} />

      <Card>
        <CardHeader>
          <CardTitle as="h2">Terms</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            {facts.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="min-w-0 break-words">{v}</dd>
              </div>
            ))}
          </dl>
          {t.notes && <p className="mt-4 text-sm whitespace-pre-line">{t.notes}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle as="h2">Renters</CardTitle>
        </CardHeader>
        <CardContent>
          <CoRenters
            tenancyId={t.id}
            people={renters}
            renterOptions={renterOptions}
            editable={canUpdate && (isDraft || live)}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle as="h2">Rent history</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="divide-y text-sm">
            {[...terms].reverse().map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
                <span className="w-28 shrink-0">{formatBusinessDate(r.effectiveFrom)}</span>
                <span className="font-medium">{formatInr(r.rentPaise)}/mo</span>
                {r.maintenanceChargePaise ? <span className="text-muted-foreground">+ {formatInr(r.maintenanceChargePaise)} maintenance</span> : null}
                <span className="text-muted-foreground ml-auto">{REASON_LABELS[r.reason]}</span>
                {r.note && <span className="text-muted-foreground w-full">{r.note}</span>}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle as="h2">Timeline</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="grid gap-2 text-sm">
            {events.map((e) => (
              <li key={e.id} className="flex flex-wrap gap-x-3">
                <span className="text-muted-foreground w-36 shrink-0">{formatDateIN(e.occurredAt)}</span>
                <span>
                  {EVENT_LABELS[e.type] ?? e.type}
                  {e.actorName ? <span className="text-muted-foreground"> · {e.actorName}</span> : <span className="text-muted-foreground"> · automatic</span>}
                </span>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}
