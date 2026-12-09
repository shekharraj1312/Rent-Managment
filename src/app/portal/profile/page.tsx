import { Suspense } from "react";
import type { Metadata } from "next";
import { requirePageRenterContext } from "@/server/auth/session";
import { db } from "@/server/db";
import { getMyContact } from "@/features/portal/service";
import { ContactForm } from "@/features/portal/contact-form";
import { PageHeader } from "@/components/layout/page-header";
import { LoadingState } from "@/components/feedback/states";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatIndianMobile } from "@/lib/phone";

export const metadata: Metadata = { title: "Profile" };

export default function PortalProfilePage() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)]">
      <PageHeader title="Profile" />
      <Suspense fallback={<LoadingState />}>
        <Profile />
      </Suspense>
    </div>
  );
}

async function Profile() {
  const ctx = await requirePageRenterContext();
  const contacts = await getMyContact(db, ctx);
  const first = contacts[0];
  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle as="h2">{ctx.links[0]?.renterName}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm">
          <p>
            <span className="text-muted-foreground">Mobile (your login): </span>
            {first ? formatIndianMobile(first.phoneNumber) : "—"}
          </p>
          <p className="text-muted-foreground">To change your mobile number or name, ask your landlord.</p>
          <p>
            <span className="text-muted-foreground">Renting from: </span>
            {[...new Set(ctx.links.map((l) => l.organizationName))].join(", ")}
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle as="h2">Contact details</CardTitle>
        </CardHeader>
        <CardContent>
          <ContactForm initial={{ email: first?.email ?? "", communicationPreference: first?.communicationPreference ?? "whatsapp" }} />
        </CardContent>
      </Card>
    </div>
  );
}
