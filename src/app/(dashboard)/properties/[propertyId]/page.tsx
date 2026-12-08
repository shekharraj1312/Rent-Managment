import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MapPin, Pencil, Plus } from "lucide-react";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import {
  getAccessibleProperty,
  getPropertyOccupancy,
  listAssignableManagers,
  listPropertyAssignments,
} from "@/features/properties/service";
import { listUnits } from "@/features/units/service";
import { PROPERTY_TYPE_LABELS } from "@/features/properties/constants";
import { ArchivePropertyButton } from "@/features/properties/property-actions-bar";
import { AssignmentsEditor } from "@/features/properties/assignments-card";
import { UnitStatusBadge } from "@/features/units/unit-status-badge";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, LoadingState } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatInr } from "@/lib/money";
import { formatIndianMobile } from "@/lib/phone";
import { uuidParam } from "@/lib/validation";

export const metadata: Metadata = { title: "Property" };

export default function PropertyPage({ params }: PageProps<"/properties/[propertyId]">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <PropertyDetail params={params} />
    </Suspense>
  );
}

async function PropertyDetail({ params }: Pick<PageProps<"/properties/[propertyId]">, "params">) {
  const { propertyId } = await params;
  if (!uuidParam.safeParse(propertyId).success) notFound();
  const ctx = await requirePageOrgContext();
  // Same 404 for "other organization", "not assigned" and "does not exist".
  const p = await getAccessibleProperty(db, ctx, propertyId).catch(() => null);
  if (!p) notFound();

  const canManageTeam = can(ctx, "member:update");
  const [occ, units, assigned, managers] = await Promise.all([
    getPropertyOccupancy(db, ctx, p.id),
    listUnits(db, ctx, { propertyId: p.id, page: 1, includeInactive: true }),
    canManageTeam ? listPropertyAssignments(db, ctx, p.id) : Promise.resolve([]),
    canManageTeam ? listAssignableManagers(db, ctx) : Promise.resolve([]),
  ]);
  const archived = p.status === "archived";

  return (
    <div className="grid gap-6">
      <PageHeader
        title={p.name}
        back={{ href: "/properties", label: "Properties" }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">{PROPERTY_TYPE_LABELS[p.type]}</Badge>
            {archived && <Badge variant="destructive">Archived</Badge>}
            <span className="flex items-center gap-1">
              <MapPin className="size-4" aria-hidden />
              {[p.addressLine1, p.addressLine2, p.locality, p.city, p.district, p.state].filter(Boolean).join(", ")} – {p.pinCode}
            </span>
          </span>
        }
        actions={
          <>
            {!archived && can(ctx, "property:update") && (
              <Button asChild variant="outline">
                <Link href={`/properties/${p.id}/edit`}>
                  <Pencil aria-hidden /> Edit
                </Link>
              </Button>
            )}
            {can(ctx, "property:archive") && <ArchivePropertyButton propertyId={p.id} archived={archived} />}
          </>
        }
      />
      {archived && <Alert>This property is archived. Its records are kept, but you can&apos;t add or edit units until you restore it.</Alert>}

      <section aria-label="Occupancy" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Units", value: occ.total },
          { label: "Occupied", value: occ.occupied },
          { label: "Vacant", value: occ.vacant },
          { label: "Occupancy", value: occ.total ? `${Math.round((occ.occupied / occ.total) * 100)}%` : "—" },
        ].map((s) => (
          <Card key={s.label} className="gap-1 py-4">
            <CardContent className="px-4">
              <p className="text-muted-foreground text-sm">{s.label}</p>
              <p className="text-2xl font-semibold">{s.value}</p>
            </CardContent>
          </Card>
        ))}
      </section>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle as="h2">Units</CardTitle>
          {!archived && can(ctx, "unit:create") && (
            <Button asChild size="sm">
              <Link href={`/properties/${p.id}/units/new`}>
                <Plus aria-hidden /> Add unit
              </Link>
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {units.rows.length === 0 ? (
            <EmptyState title="No units yet" description="Add rooms, flats, floors or shops that you rent out separately." />
          ) : (
            <ul className="divide-y">
              {units.rows.map((u) => (
                <li key={u.id}>
                  <Link href={`/units/${u.id}`} className="hover:bg-accent -mx-2 flex items-center gap-3 rounded-md px-2 py-3">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{u.name}</span>
                      <span className="text-muted-foreground block text-sm">
                        {[u.configuration, u.floor && `Floor ${u.floor}`, u.expectedRentPaise != null && `${formatInr(u.expectedRentPaise)}/month`]
                          .filter(Boolean)
                          .join(" · ") || "—"}
                      </span>
                    </span>
                    <UnitStatusBadge status={u.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {units.total > units.rows.length && (
            <Link href={`/units?propertyId=${p.id}`} className="text-primary mt-3 block text-sm hover:underline">
              View all {units.total} units
            </Link>
          )}
        </CardContent>
      </Card>

      {canManageTeam && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Property managers</CardTitle>
            <CardDescription>Property managers only see the properties you tick here.</CardDescription>
          </CardHeader>
          <CardContent>
            <AssignmentsEditor propertyId={p.id} managers={managers} assigned={assigned.map((a) => a.memberId)} />
          </CardContent>
        </Card>
      )}

      {(p.amenities.length > 0 || p.description || p.ownerName || p.ownerPhone || p.latitude) && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Details</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            {p.amenities.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {p.amenities.map((a) => (
                  <Badge key={a} variant="outline">
                    {a}
                  </Badge>
                ))}
              </div>
            )}
            {p.description && <p className="whitespace-pre-line">{p.description}</p>}
            {(p.ownerName || p.ownerPhone) && (
              <p>
                <span className="text-muted-foreground">Owner: </span>
                {[p.ownerName, p.ownerPhone && formatIndianMobile(p.ownerPhone)].filter(Boolean).join(" · ")}
              </p>
            )}
            {p.latitude && p.longitude && (
              <a
                className="text-primary w-fit hover:underline"
                href={`https://www.google.com/maps?q=${p.latitude},${p.longitude}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open in Maps
              </a>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
