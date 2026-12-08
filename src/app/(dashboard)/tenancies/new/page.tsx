import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { listUnitOptions } from "@/features/units/service";
import { listRenterOptions } from "@/features/renters/service";
import { TenancyForm } from "@/features/tenancies/tenancy-form";
import { emptyTenancyValues } from "@/features/tenancies/form-values";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, LoadingState, NoAccess } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { todayIST } from "@/lib/business-dates";

export const metadata: Metadata = { title: "New tenancy" };

export default function NewTenancyPage({ searchParams }: PageProps<"/tenancies/new">) {
  return (
    <div className="max-w-3xl">
      <PageHeader title="New tenancy" back={{ href: "/tenancies", label: "Tenancies" }} />
      <Suspense fallback={<LoadingState />}>
        <NewTenancy searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewTenancy({ searchParams }: Pick<PageProps<"/tenancies/new">, "searchParams">) {
  const ctx = await requirePageOrgContext();
  if (!can(ctx, "tenancy:create")) return <NoAccess what="creating tenancies" />;
  const sp = await searchParams;
  const [units, renterOptions] = await Promise.all([listUnitOptions(db, ctx), listRenterOptions(db, ctx)]);
  if (units.length === 0) {
    return (
      <EmptyState
        title="No units yet"
        description="Add a property and its units first."
        action={
          <Button asChild>
            <Link href="/properties">Go to properties</Link>
          </Button>
        }
      />
    );
  }
  const unitId = typeof sp.unitId === "string" ? units.find((u) => u.id === sp.unitId) : undefined;
  const renterId = typeof sp.renterId === "string" && renterOptions.some((r) => r.id === sp.renterId) ? sp.renterId : undefined;
  return (
    <TenancyForm
      mode="create"
      canActivate={can(ctx, "tenancy:activate")}
      units={units.map((u) => ({ ...u, expectedRentPaise: u.expectedRentPaise?.toString() ?? null, defaultDepositPaise: u.defaultDepositPaise?.toString() ?? null }))}
      renterOptions={renterOptions}
      initial={emptyTenancyValues({
        unitId: unitId?.id ?? "",
        rent: unitId?.expectedRentPaise != null ? String(unitId.expectedRentPaise / 100n) : "",
        deposit: unitId?.defaultDepositPaise != null ? String(unitId.defaultDepositPaise / 100n) : "",
        renterMode: renterId ? "existing" : "new",
        renterId: renterId ?? "",
        startDate: todayIST(),
      })}
    />
  );
}
