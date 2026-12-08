import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { getAccessibleUnit } from "@/features/units/service";
import { AREA_UNIT_LABELS, FURNISHING_LABELS } from "@/features/units/constants";
import { UnitStatusBadge } from "@/features/units/unit-status-badge";
import { UnitStatusControl } from "@/features/units/unit-status-control";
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
        <CardHeader>
          <CardTitle as="h2">Tenancy history</CardTitle>
        </CardHeader>
        <CardContent>
          <EmptyState title="No tenancies yet" description="Tenants and tenancies arrive in the next milestone. Their history will show here." />
        </CardContent>
      </Card>
    </div>
  );
}
