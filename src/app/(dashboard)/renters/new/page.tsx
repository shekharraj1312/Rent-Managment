import { Suspense } from "react";
import type { Metadata } from "next";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { RenterForm } from "@/features/renters/renter-form";
import { emptyRenterValues } from "@/features/renters/form-values";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState, NoAccess } from "@/components/feedback/states";

export const metadata: Metadata = { title: "Add renter" };

export default function NewRenterPage() {
  return (
    <div className="max-w-2xl">
      <PageHeader title="Add renter" description="Collect only what you need. Don't record Aadhaar or other ID numbers." back={{ href: "/renters", label: "Renters" }} />
      <Suspense fallback={<LoadingState />}>
        <NewRenter />
      </Suspense>
    </div>
  );
}

async function NewRenter() {
  const ctx = await requirePageOrgContext();
  if (!can(ctx, "renter:create")) return <NoAccess what="adding renters" />;
  return <RenterForm mode="create" initial={emptyRenterValues} />;
}
