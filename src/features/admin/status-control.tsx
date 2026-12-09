"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import { Panel, useAction } from "@/components/forms/action-panel";
import { reactivateOrganizationAction, reactivateUserAction, suspendOrganizationAction, suspendUserAction } from "./actions";

/** Suspend or reactivate an organization or a login, always with a reason (audited). */
export function StatusControl({ kind, id, name, suspended }: { kind: "organization" | "user"; id: string; name: string; suspended: boolean }) {
  const [open, setOpen] = useState(false);
  const a = useAction();
  const fieldId = `reason-${kind}-${id}`;
  const verb = suspended ? "Reactivate" : "Suspend";
  const help =
    kind === "organization"
      ? suspended
        ? "Members can work in it again, and billing and reminders resume from the next daily run."
        : "Members are locked out, and no invoices or reminders are created. Renters keep read access to their records. Nothing is deleted."
      : suspended
        ? "The person can sign in again."
        : "Signs the person out everywhere and blocks sign-in. Nothing is deleted.";
  return (
    <div className="grid gap-2">
      {a.error && <Alert variant="destructive">{a.error}</Alert>}
      <Panel title={`${verb} ${name}`} tone={suspended ? undefined : "danger"} open={open} onToggle={() => setOpen(!open)}>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const reason = new FormData(e.currentTarget).get("reason");
            const action = () =>
              kind === "organization"
                ? suspended
                  ? reactivateOrganizationAction({ organizationId: id, reason })
                  : suspendOrganizationAction({ organizationId: id, reason })
                : suspended
                  ? reactivateUserAction({ userId: id, reason })
                  : suspendUserAction({ userId: id, reason });
            a.run(action, () => setOpen(false));
          }}
        >
          <p className="text-sm">{help}</p>
          <Field id={fieldId} label="Reason (recorded in the audit log)" error={a.fe("reason")}>
            <Input id={fieldId} name="reason" placeholder="e.g. Abuse report #12, confirmed with the owner" />
          </Field>
          <Button type="submit" variant={suspended ? "default" : "destructive"} className="w-fit" disabled={a.pending}>
            {verb}
          </Button>
        </form>
      </Panel>
    </div>
  );
}
