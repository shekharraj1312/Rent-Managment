import { Suspense } from "react";
import type { Metadata } from "next";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { getOrganizationSettings } from "@/features/organizations/service";
import { PropertyForm } from "@/features/properties/property-form";
import { emptyPropertyValues } from "@/features/properties/form-values";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState, NoAccess } from "@/components/feedback/states";

export const metadata: Metadata = { title: "Add property" };

export default function NewPropertyPage() {
  return (
    <div className="max-w-2xl">
      <PageHeader title="Add property" back={{ href: "/properties", label: "Properties" }} />
      <Suspense fallback={<LoadingState />}>
        <NewPropertyForm />
      </Suspense>
    </div>
  );
}

async function NewPropertyForm() {
  const ctx = await requirePageOrgContext();
  if (!can(ctx, "property:create")) return <NoAccess what="adding properties" />;
  const settings = await getOrganizationSettings(db, ctx.organizationId);
  return <PropertyForm mode="create" initial={emptyPropertyValues({ city: settings?.city, state: settings?.state })} />;
}
