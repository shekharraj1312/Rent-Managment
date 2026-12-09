import { Suspense } from "react";
import type { Metadata } from "next";
import { LoadingState } from "@/components/feedback/states";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getRenterContext, requirePageSession } from "@/server/auth/session";
import { db } from "@/server/db";
import { listMyOrganizations } from "@/features/organizations/service";
import { OrganizationList } from "@/features/organizations/organization-list";
import { isOrgRole, ROLE_LABELS } from "@/server/permissions/roles";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Choose organization" };

/**
 * Routing hub after sign-in:
 *  - no organizations      -> renter portal if they rent through RentEase, else onboarding
 *  - valid active org      -> dashboard (unless ?switch=1)
 *  - otherwise             -> let the user choose
 */
export default function SelectOrganizationPage({ searchParams }: PageProps<"/select-organization">) {
  return (
    <main className="mx-auto w-full max-w-lg px-4 py-10">
      <h1 className="mb-1 text-xl font-semibold">Choose an organization</h1>
      <p className="text-muted-foreground mb-6 text-sm">You can switch between your organizations at any time.</p>
      <Suspense fallback={<LoadingState />}>
        <OrganizationChooser searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function OrganizationChooser({ searchParams }: Pick<PageProps<"/select-organization">, "searchParams">) {
  const session = await requirePageSession();
  const { switch: wantsSwitch } = await searchParams;
  const [orgs, renter] = await Promise.all([listMyOrganizations(db, session.user.id), getRenterContext()]);

  if (orgs.length === 0) redirect(renter ? "/portal" : "/onboarding");
  const active = session.session.activeOrganizationId;
  // A suspended organization can't be opened, so never auto-redirect into it (that would loop).
  if (!wantsSwitch && active && orgs.some((o) => o.id === active && !o.suspended)) redirect("/dashboard");

  return (
    <>
      <OrganizationList
        organizations={orgs.map((o) => ({
          id: o.id,
          name: o.name,
          roleLabel: isOrgRole(o.role) ? ROLE_LABELS[o.role] : o.role,
          suspended: o.suspended,
        }))}
      />
      {renter && (
        <Button asChild variant="secondary" className="mt-6 w-full">
          <Link href="/portal">My rentals</Link>
        </Button>
      )}
      <Button asChild variant="outline" className="mt-6 w-full">
        <Link href="/onboarding">Create another organization</Link>
      </Button>
    </>
  );
}
