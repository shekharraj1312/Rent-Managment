import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/server/auth/session";
import { Button } from "@/components/ui/button";

async function RedirectIfSignedIn() {
  if (await getSession()) redirect("/select-organization");
  return null;
}

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-6 px-4 py-16">
      <Suspense fallback={null}>
        <RedirectIfSignedIn />
      </Suspense>
      <h1 className="text-3xl font-semibold tracking-tight">
        Rent management for <span className="text-primary">Indian landlords</span>
      </h1>
      <p className="text-muted-foreground text-lg">
        Track properties, tenants, rent and receipts in one place. Record cash, bank and UPI payments. Works on any phone.
      </p>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button asChild size="lg">
          <Link href="/sign-in">Sign in with mobile number</Link>
        </Button>
        <Button asChild size="lg" variant="outline">
          <Link href="/sign-up">Create account with email</Link>
        </Button>
      </div>
    </main>
  );
}
