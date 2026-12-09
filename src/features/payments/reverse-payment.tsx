"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import { Panel, useAction } from "@/components/forms/action-panel";
import { reversePaymentAction } from "./actions";

export function ReversePayment({ paymentId }: { paymentId: string }) {
  const [open, setOpen] = useState(false);
  const a = useAction();
  return (
    <div className="grid gap-2">
      {a.error && <Alert variant="destructive">{a.error}</Alert>}
      <Panel title="Reverse this payment" tone="danger" open={open} onToggle={() => setOpen(!open)}>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            a.run(() => reversePaymentAction({ paymentId, reason: f.get("reason") }), () => setOpen(false));
          }}
        >
          <p className="text-sm">
            Use this if the payment was recorded by mistake. The amounts go back onto the invoices, the receipt is marked cancelled, and both stay in the history. Record the correct
            payment again afterwards.
          </p>
          <Field id="reverse-reason" label="Reason" error={a.fe("reason")}>
            <Input id="reverse-reason" name="reason" placeholder="e.g. Recorded against the wrong tenancy" />
          </Field>
          <Button type="submit" variant="destructive" className="w-fit" disabled={a.pending}>
            Reverse payment
          </Button>
        </form>
      </Panel>
    </div>
  );
}
