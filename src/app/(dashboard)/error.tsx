"use client";

import { Button } from "@/components/ui/button";

// Never shows error details to users; the server logs them.
export default function DashboardError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="bg-card flex flex-col items-center gap-3 rounded-xl border px-6 py-10 text-center">
      <p className="font-medium">Something went wrong loading this page.</p>
      <p className="text-muted-foreground text-sm">Please try again. If it keeps happening, contact support.</p>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
