import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { getAccessibleProperty } from "@/features/properties/service";
import { PropertyForm } from "@/features/properties/property-form";
import { AMENITY_SUGGESTIONS } from "@/features/properties/constants";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState, NoAccess } from "@/components/feedback/states";
import { uuidParam } from "@/lib/validation";
import { formatIndianMobile } from "@/lib/phone";

export const metadata: Metadata = { title: "Edit property" };

export default function EditPropertyPage({ params }: PageProps<"/properties/[propertyId]/edit">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <EditProperty params={params} />
    </Suspense>
  );
}

async function EditProperty({ params }: Pick<PageProps<"/properties/[propertyId]/edit">, "params">) {
  const { propertyId } = await params;
  if (!uuidParam.safeParse(propertyId).success) notFound();
  const ctx = await requirePageOrgContext();
  if (!can(ctx, "property:update")) return <NoAccess what="editing properties" />;
  const p = await getAccessibleProperty(db, ctx, propertyId).catch(() => null);
  if (!p) notFound();
  const known = new Set<string>(AMENITY_SUGGESTIONS);
  return (
    <div className="max-w-2xl">
      <PageHeader title={`Edit ${p.name}`} back={{ href: `/properties/${p.id}`, label: p.name }} />
      {p.status === "archived" ? (
        <NoAccess what="editing an archived property — restore it first" />
      ) : (
        <PropertyForm
          mode="edit"
          propertyId={p.id}
          initial={{
            name: p.name,
            type: p.type,
            addressLine1: p.addressLine1,
            addressLine2: p.addressLine2 ?? "",
            locality: p.locality ?? "",
            city: p.city,
            district: p.district ?? "",
            state: p.state,
            pinCode: p.pinCode,
            latitude: p.latitude ?? "",
            longitude: p.longitude ?? "",
            description: p.description ?? "",
            amenities: p.amenities.filter((a) => known.has(a)),
            otherAmenities: p.amenities.filter((a) => !known.has(a)).join(", "),
            ownerName: p.ownerName ?? "",
            ownerPhone: p.ownerPhone ? formatIndianMobile(p.ownerPhone) : "",
            createSingleUnit: false,
          }}
        />
      )}
    </div>
  );
}
