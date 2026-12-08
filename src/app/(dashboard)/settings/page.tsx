import { Suspense } from "react";
import type { Metadata } from "next";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { getOrganizationSettings } from "@/features/organizations/service";
import { ROLE_LABELS } from "@/server/permissions/roles";
import { formatIndianMobile } from "@/lib/phone";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SignOutEverywhereButton } from "@/features/auth/sign-out-buttons";
import { LoadingState, NoAccess } from "@/components/feedback/states";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <Settings />
    </Suspense>
  );
}

async function Settings() {
  const ctx = await requirePageOrgContext();
  const canRead = can(ctx, "settings:read");
  const settings = canRead ? await getOrganizationSettings(db, ctx.organizationId) : null;

  return (
    <div className="grid max-w-2xl gap-6">
      <h1 className="text-2xl font-semibold">Settings</h1>
      {canRead ? (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Organization</CardTitle>
            <CardDescription>Editing arrives with team management (Milestone 2).</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Name</dt>
              <dd>{ctx.organizationName}</dd>
              <dt className="text-muted-foreground">Owner</dt>
              <dd>{settings?.ownerName ?? "—"}</dd>
              <dt className="text-muted-foreground">Location</dt>
              <dd>{settings ? `${settings.city}, ${settings.state}` : "—"}</dd>
              <dt className="text-muted-foreground">Contact</dt>
              <dd>
                {[settings?.contactPhone && formatIndianMobile(settings.contactPhone), settings?.contactEmail].filter(Boolean).join(" · ") || "—"}
              </dd>
              <dt className="text-muted-foreground">Currency / time zone</dt>
              <dd>
                {settings?.currency ?? "INR"} · {settings?.timezone ?? "Asia/Kolkata"}
              </dd>
            </dl>
          </CardContent>
        </Card>
      ) : (
        <NoAccess what="organization settings" />
      )}
      <Card>
        <CardHeader>
          <CardTitle as="h2">Your account</CardTitle>
          <CardDescription>Your role here: {ROLE_LABELS[ctx.role]}</CardDescription>
        </CardHeader>
        <CardContent>
          <SignOutEverywhereButton />
        </CardContent>
      </Card>
    </div>
  );
}
