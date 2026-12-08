import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil, Plus } from "lucide-react";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { getAccessibleUnit } from "@/features/units/service";
import { AREA_UNIT_LABELS, FURNISHING_LABELS } from "@/features/units/constants";
import { UnitStatusBadge } from "@/features/units/unit-status-badge";
import { UnitStatusControl } from "@/features/units/unit-status-control";
import { listUnitTenancies } from "@/features/tenancies/service";
import { TenancyStatusBadge } from "@/features/tenancies/tenancy-status-badge";
import { formatBusinessDate, todayIST } from "@/lib/business-dates";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, LoadingState } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatInr } from "@/lib/money";
import { formatDateIN } from "@/lib/dates";
import { uuidParam } from "@/lib/validation";

export const metadata: Metadata = { title: "Unit" };

export default function UnitPage({ params }: PageProps<"/units/[unitId]">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <UnitDetail params={params} />
    </Suspense>
  );
}

async function UnitDetail({ params }: Pick<PageProps<"/units/[unitId]">, "params">) {
  const { unitId } = await params;
  if (!uuidParam.safeParse(unitId).success) notFound();
  const ctx = await requirePageOrgContext();
  const row = await getAccessibleUnit(db, ctx, unitId).catch(() => null);
  if (!row) notFound();
  const { unit: u, property: p } = row;
  const editable = p.status === "active" && can(ctx, "unit:update");
  const today = todayIST();
  const history = can(ctx, "tenancy:read") ? await listUnitTenancies(db, ctx, u.id, { today }) : [];
  const holding = history.some((t) => ["pending_approval", "scheduled", "active", "notice_given"].includes(t.status));
  const canStart = p.status === "active" && u.status !== "inactive" && can(ctx, "tenancy:create");

  const facts: [string, string | null][] = [
    ["Configuration", u.configuration],
    ["Floor", u.floor],
    ["Furnishing", FURNISHING_LABELS[u.furnishing]],
    ["Area", u.area && u.areaUnit ? `${Number(u.area).toLocaleString("en-IN")} ${AREA_UNIT_LABELS[u.areaUnit]}` : null],
    ["Expected rent", u.expectedRentPaise != null ? `${formatInr(u.expectedRentPaise)} / month` : null],
    ["Usual deposit", u.defaultDepositPaise != null ? formatInr(u.defaultDepositPaise) : null],
    ["Added on", formatDateIN(u.createdAt)],
  ];

  return (
    <div className="grid max-w-3xl gap-6">
      <PageHeader
        title={u.name}
        back={{ href: `/properties/${p.id}`, label: p.name }}
        description={<UnitStatusBadge status={u.status} />}
        actions={
          editable && (
            <Button asChild variant="outline">
              <Link href={`/units/${u.id}/edit`}>
                <Pencil aria-hidden /> Edit
              </Link>
            </Button>
          )
        }
      />
      <Card>
        <CardHeader>
          <CardTitle as="h2">Details</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            {facts.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd>{v ?? "—"}</dd>
              </div>
            ))}
          </dl>
          {u.notes && <p className="mt-4 text-sm whitespace-pre-line">{u.notes}</p>}
        </CardContent>
      </Card>
      {editable && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Status</CardTitle>
          </CardHeader>
          <CardContent>
            <UnitStatusControl unitId={u.id} status={u.status} />
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle as="h2">Tenancy history</CardTitle>
          {canStart && (
            <Button asChild size="sm" variant={holding ? "outline" : "default"}>
              <Link href={`/tenancies/new?unitId=${u.id}`}>
                <Plus aria-hidden /> {holding ? "Plan next tenancy" : "Start tenancy"}
              </Link>
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <EmptyState title="No tenancies yet" description={canStart ? "Start a tenancy when a renter moves in." : undefined} />
          ) : (
            <ul className="divide-y">
              {history.map((t) => (
                <li key={t.id}>
                  <Link href={`/tenancies/${t.id}`} className="hover:bg-accent -mx-2 flex items-center gap-3 rounded-md px-2 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{t.primaryRenter ?? "—"}</span>
                      <span className="text-muted-foreground block text-sm">
                        {formatBusinessDate(t.startDate)} – {t.endDate ? formatBusinessDate(t.endDate) : "ongoing"}
                        {t.currentRentPaise != null && ` · ${formatInr(t.currentRentPaise)}/mo`}
                      </span>
                    </span>
                    <TenancyStatusBadge tenancy={t} today={today} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
