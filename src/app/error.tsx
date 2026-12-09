"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";

// Catch-all for pages outside the dashboard (portal, admin, sign-in, links).
// Never shows error details; the server logs them with the digest.
export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-3 px-4 py-16 text-center" role="alert">
      <h1 className="text-lg font-semibold">Something went wrong</h1>
      <p className="text-muted-foreground text-sm">
        Please try again. If it keeps happening, contact support{error.digest ? ` and mention code ${error.digest}` : ""}.
      </p>
      <div className="flex gap-2">
        <Button onClick={reset}>Try again</Button>
        <Button asChild variant="outline">
          <Link href="/">Go home</Link>
        </Button>
      </div>
    </main>
  );
}
