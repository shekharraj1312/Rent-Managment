import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { getSession } from "@/server/auth/session";
import { db } from "@/server/db";
import { getInvitationPreview } from "@/features/team/service";
import { AcceptInvitationButton } from "@/features/team/accept-invitation";
import { SignOutButton } from "@/features/auth/sign-out-buttons";
import { isPlaceholderEmail } from "@/server/auth/placeholder";
import { formatIndianMobile } from "@/lib/phone";
import { withNext } from "@/lib/safe-next";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LoadingState } from "@/components/feedback/states";

// The token is a bearer secret: keep it out of Referer headers and search indexes.
export const metadata: Metadata = { title: "Invitation", referrer: "no-referrer", robots: { index: false, follow: false } };

export default function InvitePage({ params }: PageProps<"/invite/[token]">) {
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-md content-center gap-6 p-4">
      <p className="text-center text-lg font-semibold">RentEase</p>
      <Suspense fallback={<LoadingState />}>
        <Invitation params={params} />
      </Suspense>
    </main>
  );
}

const STATE_MESSAGES = {
  expired: "This invitation has expired. Ask the person who invited you for a new link.",
  accepted: "This invitation has already been used.",
  revoked: "This invitation was cancelled. Ask the person who invited you for a new link.",
} as const;

async function Invitation({ params }: { params: PageProps<"/invite/[token]">["params"] }) {
  const { token } = await params;
  const preview = /^[A-Za-z0-9_-]{20,100}$/.test(token) ? await getInvitationPreview(db, token) : null;

  if (!preview) {
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h1">Invitation not found</CardTitle>
          <CardDescription>Check that you opened the full link, or ask for a new one.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (preview.state !== "valid") {
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h1">Invitation to {preview.organizationName}</CardTitle>
          <CardDescription>{STATE_MESSAGES[preview.state]}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline">
            <Link href="/sign-in">Go to sign in</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const session = await getSession();
  const invitePath = `/invite/${token}`;
  const signedInAs = session
    ? [session.user.phoneNumber && formatIndianMobile(session.user.phoneNumber), !isPlaceholderEmail(session.user.email) && session.user.email]
        .filter(Boolean)
        .join(" · ")
    : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h1">Join {preview.organizationName}</CardTitle>
        <CardDescription>
          You&apos;ve been invited as <strong>{preview.roleLabel}</strong>. This invitation is for{" "}
          {preview.channel === "phone" ? "mobile number" : "email"} <strong>{preview.maskedContact}</strong>.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {session ? (
          <>
            <p className="text-muted-foreground text-sm">Signed in as {signedInAs || session.user.name}.</p>
            <AcceptInvitationButton token={token} />
            <p className="text-muted-foreground text-sm">
              Not the right account? <SignOutButton className="inline h-auto p-0 align-baseline" redirectTo={withNext("/sign-in", invitePath)} />
            </p>
          </>
        ) : (
          <>
            <p className="text-muted-foreground text-sm">
              {preview.channel === "phone"
                ? "Sign in with that mobile number. We'll send a code on WhatsApp."
                : "Sign in or create an account with that email address, then come back to accept."}
            </p>
            <Button asChild>
              <Link href={withNext("/sign-in", invitePath)}>Sign in to accept</Link>
            </Button>
            {preview.channel === "email" && (
              <Button asChild variant="outline">
                <Link href={withNext("/sign-up", invitePath)}>Create an account</Link>
              </Button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
