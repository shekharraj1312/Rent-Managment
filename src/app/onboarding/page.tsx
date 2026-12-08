import { Suspense } from "react";
import type { Metadata } from "next";
import { LoadingState } from "@/components/feedback/states";
import { requirePageSession } from "@/server/auth/session";
import { isPlaceholderEmail } from "@/server/auth/auth";
import { formatIndianMobile } from "@/lib/phone";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CreateOrganizationForm } from "@/features/organizations/create-organization-form";

export const metadata: Metadata = { title: "Set up your organization" };

export default function OnboardingPage() {
  return (
    <main className="mx-auto w-full max-w-lg px-4 py-10">
      <Card>
        <CardHeader>
          <CardTitle as="h1" className="text-xl">Set up your organization</CardTitle>
          <CardDescription>
            Your properties, tenants and rent records live inside an organization. You can invite your team later.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<LoadingState />}>
            <OnboardingForm />
          </Suspense>
        </CardContent>
      </Card>
    </main>
  );
}

async function OnboardingForm() {
  const session = await requirePageSession();
  const phone = (session.user as { phoneNumber?: string | null }).phoneNumber ?? undefined;
  return (
    <>
      <CreateOrganizationForm
        defaultOwnerName={session.user.name || undefined}
        defaultPhone={phone ? formatIndianMobile(phone) : undefined}
      />
      {isPlaceholderEmail(session.user.email) ? null : (
        <p className="text-muted-foreground mt-4 text-xs">Signed in as {session.user.email}</p>
      )}
    </>
  );
}
