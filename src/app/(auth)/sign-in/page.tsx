import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/server/auth/session";
import { SignInForm } from "@/features/auth/sign-in-form";
import { safeNextPath } from "@/lib/safe-next";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <>
      <SignInForm />
      <Suspense fallback={null}>
        <RedirectIfSignedIn searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function RedirectIfSignedIn({ searchParams }: { searchParams: PageProps<"/sign-in">["searchParams"] }) {
  if (await getSession()) {
    const { next } = await searchParams;
    redirect(safeNextPath(next));
  }
  return null;
}
