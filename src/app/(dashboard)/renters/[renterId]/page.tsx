import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { getAccessibleRenter, listRenterTenancies } from "@/features/renters/service";
import { COMMUNICATION_LABELS, VERIFICATION_LABELS } from "@/features/renters/constants";
import { ArchiveRenterButton } from "@/features/renters/archive-renter-button";
import { TenancyStatusBadge } from "@/features/tenancies/tenancy-status-badge";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, LoadingState } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatIndianMobile } from "@/lib/phone";
import { formatDateIN } from "@/lib/dates";
import { formatBusinessDate, todayIST } from "@/lib/business-dates";
import { uuidParam } from "@/lib/validation";
import { getPortalStatus } from "@/features/portal/invitations";
import { PortalAccess } from "@/features/portal/portal-access";

export const metadata: Metadata = { title: "Renter" };

export default function RenterPage({ params }: PageProps<"/renters/[renterId]">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <RenterDetail params={params} />
    </Suspense>
  );
}

async function RenterDetail({ params }: Pick<PageProps<"/renters/[renterId]">, "params">) {
  const { renterId } = await params;
  if (!uuidParam.safeParse(renterId).success) notFound();
  const ctx = await requirePageOrgContext();
  const r = await getAccessibleRenter(db, ctx, renterId).catch(() => null);
  if (!r) notFound();
  const [history, portal] = await Promise.all([listRenterTenancies(db, ctx, renterId), getPortalStatus(db, ctx, renterId)]);
  const today = todayIST();
  const archived = r.status === "archived";

  const facts: [string, string | null][] = [
    ["Mobile", formatIndianMobile(r.phoneNumber)],
    ["Email", r.email],
    ["Occupation", r.occupation],
    ["Occupants", r.occupants ? String(r.occupants) : null],
    ["Address", r.address],
    ["Emergency contact", r.emergencyContactName || r.emergencyContactPhone ? [r.emergencyContactName, r.emergencyContactPhone && formatIndianMobile(r.emergencyContactPhone)].filter(Boolean).join(" · ") : null],
    ["Messages by", COMMUNICATION_LABELS[r.communicationPreference]],
    ["Consent to messages", r.communicationConsentAt ? `Yes, recorded ${formatDateIN(r.communicationConsentAt)}` : "Not recorded"],
    ["Verification", VERIFICATION_LABELS[r.verificationStatus]],
    ["Added on", formatDateIN(r.createdAt)],
  ];

  return (
    <div className="grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title={r.fullName}
        back={{ href: "/renters", label: "Renters" }}
        description={archived ? <Badge variant="secondary">Archived</Badge> : undefined}
        actions={
          <div className="flex flex-wrap items-start gap-2">
            {!archived && can(ctx, "renter:update") && (
              <Button asChild variant="outline">
                <Link href={`/renters/${r.id}/edit`}>
                  <Pencil aria-hidden /> Edit
                </Link>
              </Button>
            )}
            {can(ctx, "renter:archive") && <ArchiveRenterButton renterId={r.id} archived={archived} />}
          </div>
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
                <dd className="min-w-0 break-words">{v ?? "—"}</dd>
              </div>
            ))}
          </dl>
          {r.verificationNotes && <p className="mt-4 text-sm whitespace-pre-line">{r.verificationNotes}</p>}
          {r.notes && <p className="mt-4 text-sm whitespace-pre-line">{r.notes}</p>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle as="h2">Tenancies</CardTitle>
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <EmptyState
              title="No tenancies yet"
              description={!archived && can(ctx, "tenancy:create") ? "Start one from a vacant unit." : undefined}
              action={
                !archived &&
                can(ctx, "tenancy:create") && (
                  <Button asChild size="sm">
                    <Link href={`/tenancies/new?renterId=${r.id}`}>Start a tenancy</Link>
                  </Button>
                )
              }
            />
          ) : (
            <ul className="divide-y">
              {history.map((t) => (
                <li key={t.id}>
                  <Link href={`/tenancies/${t.id}`} className="hover:bg-accent -mx-2 flex items-center gap-3 rounded-md px-2 py-3">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">
                        {t.propertyName} · {t.unitName}
                      </span>
                      <span className="text-muted-foreground block text-sm">
                        {formatBusinessDate(t.startDate)} – {t.endDate ? formatBusinessDate(t.endDate) : "ongoing"}
                        {!t.isPrimary && " · co-renter"}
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
      {!archived && can(ctx, "renter:update") && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Renter portal</CardTitle>
          </CardHeader>
          <CardContent>
            <PortalAccess
              renterId={r.id}
              linkedSince={portal.linkedSince ? formatDateIN(portal.linkedSince) : null}
              pendingUntil={portal.pendingUntil ? formatDateIN(portal.pendingUntil) : null}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
