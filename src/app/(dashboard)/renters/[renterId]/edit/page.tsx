import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { getAccessibleRenter } from "@/features/renters/service";
import { RenterForm } from "@/features/renters/renter-form";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState, NoAccess } from "@/components/feedback/states";
import { formatIndianMobile } from "@/lib/phone";
import { uuidParam } from "@/lib/validation";

export const metadata: Metadata = { title: "Edit renter" };

export default function EditRenterPage({ params }: PageProps<"/renters/[renterId]/edit">) {
  return (
    <div className="max-w-2xl">
      <Suspense fallback={<LoadingState />}>
        <EditRenter params={params} />
      </Suspense>
    </div>
  );
}

async function EditRenter({ params }: Pick<PageProps<"/renters/[renterId]/edit">, "params">) {
  const { renterId } = await params;
  if (!uuidParam.safeParse(renterId).success) notFound();
  const ctx = await requirePageOrgContext();
  const r = await getAccessibleRenter(db, ctx, renterId).catch(() => null);
  if (!r) notFound();
  if (!can(ctx, "renter:update")) return <NoAccess what="editing renters" />;
  return (
    <>
      <PageHeader title={`Edit ${r.fullName}`} back={{ href: `/renters/${r.id}`, label: r.fullName }} />
      <RenterForm
        mode="edit"
        renterId={r.id}
        initial={{
          fullName: r.fullName,
          phoneNumber: formatIndianMobile(r.phoneNumber),
          email: r.email ?? "",
          address: r.address ?? "",
          occupation: r.occupation ?? "",
          occupants: r.occupants ? String(r.occupants) : "",
          emergencyContactName: r.emergencyContactName ?? "",
          emergencyContactPhone: r.emergencyContactPhone ? formatIndianMobile(r.emergencyContactPhone) : "",
          emergencyContactConsent: r.emergencyContactConsent,
          verificationStatus: r.verificationStatus,
          verificationNotes: r.verificationNotes ?? "",
          communicationPreference: r.communicationPreference,
          communicationConsent: !!r.communicationConsentAt,
          notes: r.notes ?? "",
        }}
      />
    </>
  );
}
