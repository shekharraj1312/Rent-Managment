"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { useAction } from "@/components/forms/action-panel";
import { markMyNotificationsReadAction } from "@/features/portal/actions";
import { markNotificationsReadAction, retryFailedEmailsAction, sendReminderAction } from "./actions";

export function MarkAllReadButton({ audience }: { audience: "staff" | "renter" }) {
  const a = useAction();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={a.pending}
      onClick={() => a.run(() => (audience === "staff" ? markNotificationsReadAction({}) : markMyNotificationsReadAction({})))}
    >
      Mark all as read
    </Button>
  );
}

export function RetryFailedButton() {
  const a = useAction();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="grid gap-2">
      {a.error && <Alert variant="destructive">{a.error}</Alert>}
      {msg && (
        <Alert variant="success" role="status">
          {msg}
        </Alert>
      )}
      <Button
        size="sm"
        className="w-fit"
        disabled={a.pending}
        onClick={() =>
          a.run(async () => {
            const res = await retryFailedEmailsAction({});
            if (res.ok) setMsg(`${res.data.sent} sent, ${res.data.failed} still failing.`);
            return res;
          })
        }
      >
        {a.pending ? "Retrying…" : "Retry failed emails"}
      </Button>
    </div>
  );
}

/** Invoice page: send a reminder now (in-app + email to the renters). */
export function SendReminderButton({ invoiceId }: { invoiceId: string }) {
  const a = useAction();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="grid gap-2">
      <Button
        variant="outline"
        disabled={a.pending}
        onClick={() =>
          a.run(async () => {
            const res = await sendReminderAction({ invoiceId });
            if (res.ok) {
              const { inApp, emailsSent, emailsFailed } = res.data;
              setMsg(
                inApp + emailsSent + emailsFailed === 0
                  ? "Nobody to notify: the renter doesn't use the portal or have an email. Share on WhatsApp instead."
                  : "Reminder sent: " + [inApp && `${inApp} in the portal`, emailsSent && `${emailsSent} by email`, emailsFailed && `${emailsFailed} email failed`].filter(Boolean).join(", ") + ".",
              );
            }
            return res;
          })
        }
      >
        {a.pending ? "Sending…" : "Send reminder"}
      </Button>
      {a.error && <p className="text-destructive text-sm">{a.error}</p>}
      {msg && (
        <p role="status" className="text-muted-foreground text-sm">
          {msg}
        </p>
      )}
    </div>
  );
}
