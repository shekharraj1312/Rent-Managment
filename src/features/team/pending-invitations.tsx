"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { formatIndianMobile } from "@/lib/phone";
import { ROLE_LABELS, type OrgRole } from "@/lib/roles";
import { regenerateInvitationLinkAction, revokeInvitationAction } from "./actions";
import { InviteLinkPanel } from "./share-link";

type Invitation = {
  id: string;
  email: string | null;
  phoneNumber: string | null;
  role: string;
  expired: boolean;
  expiresLabel: string;
  invitedBy: string;
};

export function PendingInvitations({ invitations }: { invitations: Invitation[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<{ id: string; url: string; message: string; phone: string | null; emailed: boolean } | null>(null);

  if (invitations.length === 0) return <p className="text-muted-foreground text-sm">No pending invitations.</p>;

  return (
    <div className="grid gap-3">
      {error && <Alert variant="destructive">{error}</Alert>}
      <ul className="divide-y">
        {invitations.map((inv) => (
          <li key={inv.id} className="grid gap-3 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{inv.phoneNumber ? formatIndianMobile(inv.phoneNumber) : inv.email}</span>
                <span className="text-muted-foreground block text-sm">
                  {ROLE_LABELS[inv.role as OrgRole] ?? inv.role} · invited by {inv.invitedBy || "—"} ·{" "}
                  {inv.expired ? "expired" : `expires ${inv.expiresLabel}`}
                </span>
              </span>
              {inv.expired && <Badge variant="destructive">Expired</Badge>}
              <Button
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    setError(null);
                    const res = await regenerateInvitationLinkAction({ invitationId: inv.id });
                    if (!res.ok) return setError(res.error);
                    setLink({
                      id: inv.id,
                      url: res.data.url,
                      phone: inv.phoneNumber,
                      emailed: res.data.emailed,
                      message: `You're invited to join ${res.data.organizationName} on RentEase as ${ROLE_LABELS[inv.role as OrgRole] ?? inv.role}. Open this link to accept: ${res.data.url}`,
                    });
                    router.refresh();
                  })
                }
              >
                New link
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive"
                disabled={pending}
                onClick={() => {
                  if (!window.confirm("Cancel this invitation? The link will stop working.")) return;
                  start(async () => {
                    setError(null);
                    const res = await revokeInvitationAction({ invitationId: inv.id });
                    if (!res.ok) return setError(res.error);
                    if (link?.id === inv.id) setLink(null);
                    router.refresh();
                  });
                }}
              >
                Cancel
              </Button>
            </div>
            {link?.id === inv.id && <InviteLinkPanel url={link.url} message={link.message} phoneE164={link.phone} emailed={link.emailed} />}
          </li>
        ))}
      </ul>
    </div>
  );
}
