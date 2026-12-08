"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { acceptInvitationAction } from "./actions";

export function AcceptInvitationButton({ token }: { token: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="grid gap-3">
      {error && <Alert variant="destructive">{error}</Alert>}
      <Button
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await acceptInvitationAction({ token });
            if (!res.ok) return setError(res.error);
            router.replace("/dashboard");
            router.refresh();
          })
        }
      >
        {pending ? "Joining…" : "Accept and join"}
      </Button>
    </div>
  );
}
