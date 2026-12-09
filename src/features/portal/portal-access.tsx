"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { useAction } from "@/components/forms/action-panel";
import { InviteLinkPanel } from "@/features/team/share-link";
import { invitePortalAction, revokePortalAction } from "./actions";

/** Landlord: give a renter portal access (one-time link) or take it away. */
export function PortalAccess({ renterId, linkedSince, pendingUntil }: { renterId: string; linkedSince: string | null; pendingUntil: string | null }) {
  const a = useAction();
  const [link, setLink] = useState<{ url: string; message: string; phoneNumber: string } | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  if (linkedSince) {
    return (
      <div className="grid gap-3 text-sm">
        {a.error && <Alert variant="destructive">{a.error}</Alert>}
        <p>
          Uses the renter portal since {linkedSince}. They can see their rent, invoices and receipts, and raise repair requests.
        </p>
        {confirmRevoke ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="destructive" size="sm" disabled={a.pending} onClick={() => a.run(() => revokePortalAction({ renterId }), () => setConfirmRevoke(false))}>
              Yes, remove access
            </Button>
            <Button variant="outline" size="sm" onClick={() => setConfirmRevoke(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button variant="outline" size="sm" className="w-fit" onClick={() => setConfirmRevoke(true)}>
            Remove portal access
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="grid gap-3 text-sm">
      {a.error && <Alert variant="destructive">{a.error}</Alert>}
      {link ? (
        <InviteLinkPanel url={link.url} message={link.message} phoneE164={link.phoneNumber} />
      ) : (
        <>
          <p className="text-muted-foreground">
            Let the renter see their rent, invoices and receipts, and raise repair requests from their phone. They sign in with their mobile number.
            {pendingUntil && ` A link was shared earlier (valid until ${pendingUntil}); a new link replaces it.`}
          </p>
          <Button
            size="sm"
            className="w-fit"
            disabled={a.pending}
            onClick={() =>
              a.run(async () => {
                const res = await invitePortalAction({ renterId });
                if (res.ok) setLink(res.data);
                return res;
              })
            }
          >
            {a.pending ? "Creating link…" : pendingUntil ? "Create a new portal link" : "Invite to portal"}
          </Button>
        </>
      )}
    </div>
  );
}
