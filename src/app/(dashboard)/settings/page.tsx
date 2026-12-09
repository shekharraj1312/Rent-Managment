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
import { CreateOrganizationForm } from "@/features/organizations/create-organization-form";
import { INDIAN_STATES } from "@/lib/india";
import { BillingSettingsForm } from "@/features/organizations/billing-settings-form";
import { ReminderSettingsForm } from "@/features/organizations/reminder-settings-form";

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
  const canEdit = can(ctx, "settings:update") && can(ctx, "organization:update");
  const state = (INDIAN_STATES as readonly string[]).includes(settings?.state ?? "") ? (settings!.state as (typeof INDIAN_STATES)[number]) : "Bihar";

  return (
    <div className="grid max-w-2xl gap-6">
      <h1 className="text-2xl font-semibold">Settings</h1>
      {canRead ? (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Organization</CardTitle>
            <CardDescription>{canEdit ? "Shown on receipts and messages to tenants." : "Only owners and admins can change these."}</CardDescription>
          </CardHeader>
          <CardContent>
            {canEdit ? (
              <CreateOrganizationForm
                mode="edit"
                initial={{
                  organizationName: ctx.organizationName,
                  ownerName: settings?.ownerName ?? "",
                  city: settings?.city ?? "",
                  state,
                  contactPhone: settings?.contactPhone ? formatIndianMobile(settings.contactPhone) : "",
                  contactEmail: settings?.contactEmail ?? "",
                }}
              />
            ) : (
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
            )}
          </CardContent>
        </Card>
      ) : (
        <NoAccess what="organization settings" />
      )}
      {canRead && settings && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Billing</CardTitle>
            <CardDescription>Invoice and receipt numbers restart each financial year.</CardDescription>
          </CardHeader>
          <CardContent>
            {can(ctx, "settings:update") ? (
              <BillingSettingsForm initial={{ landlordPan: settings.landlordPan ?? "", invoiceLeadDays: settings.invoiceLeadDays }} />
            ) : (
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Landlord PAN</dt>
                <dd>{settings.landlordPan ? "On file" : "—"}</dd>
                <dt className="text-muted-foreground">Invoices created</dt>
                <dd>{settings.invoiceLeadDays} days before each period</dd>
              </dl>
            )}
          </CardContent>
        </Card>
      )}
      {canRead && settings && can(ctx, "settings:update") && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Rent reminders</CardTitle>
            <CardDescription>Automatic reminders for unpaid invoices, sent each morning.</CardDescription>
          </CardHeader>
          <CardContent>
            <ReminderSettingsForm
              initial={{
                remindersEnabled: settings.remindersEnabled,
                reminderDaysBefore: settings.reminderDaysBefore,
                overdueReminderEveryDays: settings.overdueReminderEveryDays,
                overdueReminderMax: settings.overdueReminderMax,
              }}
            />
          </CardContent>
        </Card>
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
