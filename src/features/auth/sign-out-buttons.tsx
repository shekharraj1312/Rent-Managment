"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";

/** Only navigates away once the server confirms the session is revoked. */
export function SignOutButton({ className, redirectTo = "/sign-in" }: { className?: string; redirectTo?: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="ghost"
      size="sm"
      className={className}
      disabled={pending}
      onClick={async () => {
        setPending(true);
        const res = await authClient.signOut();
        setPending(false);
        if (res.error) {
          window.alert("Could not sign out. Please check your connection and try again.");
          return;
        }
        router.replace(redirectTo);
        router.refresh();
      }}
    >
      <LogOut aria-hidden /> {pending ? "Signing out…" : "Sign out"}
    </Button>
  );
}

export function SignOutEverywhereButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={async () => {
        if (!window.confirm("Sign out on all phones and computers, including this one?")) return;
        setPending(true);
        const revoked = await authClient.revokeSessions();
        if (revoked.error) {
          setPending(false);
          window.alert("Could not sign out of all devices. Please try again.");
          return;
        }
        await authClient.signOut();
        router.replace("/sign-in");
        router.refresh();
      }}
    >
      {pending ? "Signing out…" : "Sign out of all devices"}
    </Button>
  );
}
