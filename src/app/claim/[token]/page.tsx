import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { getSession } from "@/server/auth/session";
import { db } from "@/server/db";
import { getPortalInvitationPreview } from "@/features/portal/invitations";
import { ClaimPortalButton } from "@/features/portal/claim-button";
import { SignOutButton } from "@/features/auth/sign-out-buttons";
import { formatIndianMobile } from "@/lib/phone";
import { withNext } from "@/lib/safe-next";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LoadingState } from "@/components/feedback/states";

// The token is a bearer secret: keep it out of Referer headers and search indexes.
export const metadata: Metadata = { title: "Your rental", referrer: "no-referrer", robots: { index: false, follow: false } };

export default function ClaimPage({ params }: PageProps<"/claim/[token]">) {
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-md content-center gap-6 p-4">
      <p className="text-center text-lg font-semibold">RentEase</p>
      <Suspense fallback={<LoadingState />}>
        <Claim params={params} />
      </Suspense>
    </main>
  );
}

const STATE_MESSAGES = {
  expired: "This link has expired. Ask your landlord to share a new one.",
  accepted: "This link has already been used. Sign in with your mobile number to see your rental.",
  revoked: "This link was replaced or cancelled. Ask your landlord for the latest one.",
} as const;

async function Claim({ params }: { params: PageProps<"/claim/[token]">["params"] }) {
  const { token } = await params;
  const preview = /^[A-Za-z0-9_-]{20,100}$/.test(token) ? await getPortalInvitationPreview(db, token) : null;

  if (!preview) {
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h1">Link not found</CardTitle>
          <CardDescription>Check that you opened the full link, or ask your landlord for a new one.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (preview.state !== "valid") {
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h1">Your rental with {preview.organizationName}</CardTitle>
          <CardDescription>{STATE_MESSAGES[preview.state]}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline">
            <Link href={withNext("/sign-in", "/portal")}>Sign in</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const session = await getSession();
  const claimPath = `/claim/${token}`;
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h1">Namaste {preview.renterFirstName}</CardTitle>
        <CardDescription>
          {preview.organizationName} has added you to RentEase. See your rent, invoices and receipts, and raise repair requests. This link is for mobile number{" "}
          <strong>{preview.maskedPhone}</strong>.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {session ? (
          <>
            <p className="text-muted-foreground text-sm">
              Signed in as {session.user.phoneNumber ? formatIndianMobile(session.user.phoneNumber) : session.user.name || "another account"}.
            </p>
            <ClaimPortalButton token={token} />
            <p className="text-muted-foreground text-sm">
              Not your number? <SignOutButton className="inline h-auto p-0 align-baseline" redirectTo={withNext("/sign-in", claimPath)} />
            </p>
          </>
        ) : (
          <>
            <p className="text-muted-foreground text-sm">Sign in with that mobile number. We&apos;ll send a code on WhatsApp. No password needed.</p>
            <Button asChild>
              <Link href={withNext("/sign-in", claimPath)}>Continue with mobile number</Link>
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
