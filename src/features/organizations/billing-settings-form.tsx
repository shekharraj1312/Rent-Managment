"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import { useAction } from "@/components/forms/action-panel";
import { updateBillingSettingsAction } from "./actions";

export function BillingSettingsForm({ initial }: { initial: { landlordPan: string; invoiceLeadDays: number } }) {
  const a = useAction();
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setSaved(false);
        const f = new FormData(e.currentTarget);
        a.run(() => updateBillingSettingsAction({ landlordPan: f.get("landlordPan"), invoiceLeadDays: f.get("invoiceLeadDays") }), () => setSaved(true));
      }}
    >
      {a.error && <Alert variant="destructive">{a.error}</Alert>}
      {saved && (
        <Alert variant="success" role="status">
          Billing settings saved.
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="landlordPan" label="Landlord PAN (optional)" hint="Printed on receipts. Renters claiming HRA may need it." error={a.fe("landlordPan")}>
          <Input name="landlordPan" defaultValue={initial.landlordPan} autoCapitalize="characters" maxLength={10} placeholder="ABCDE1234F" />
        </Field>
        <Field id="invoiceLeadDays" label="Create invoices this many days early" hint="0 to 28. Invoices are created this many days before each period starts." error={a.fe("invoiceLeadDays")}>
          <Input name="invoiceLeadDays" type="number" inputMode="numeric" min={0} max={28} defaultValue={initial.invoiceLeadDays} />
        </Field>
      </div>
      <Button type="submit" className="w-fit" disabled={a.pending}>
        {a.pending ? "Saving…" : "Save billing settings"}
      </Button>
    </form>
  );
}
