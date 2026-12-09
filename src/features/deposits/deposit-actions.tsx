"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import { Panel, useAction } from "@/components/forms/action-panel";
import { MANUAL_PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from "@/features/invoices/status";
import { recordDepositAction } from "./actions";

const KINDS = [
  { value: "received", label: "Deposit received" },
  { value: "refund", label: "Deposit refunded" },
  { value: "adjustment_up", label: "Correction: add" },
  { value: "adjustment_down", label: "Correction: subtract" },
] as const;

export function DepositActions({ tenancyId, today, suggested }: { tenancyId: string; today: string; suggested: string }) {
  const [open, setOpen] = useState(false);
  const a = useAction();
  return (
    <div className="grid gap-2">
      {a.error && <Alert variant="destructive">{a.error}</Alert>}
      <Panel title="Record deposit money" open={open} onToggle={() => setOpen(!open)}>
        <form
          className="grid gap-3 sm:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            a.run(
              () =>
                recordDepositAction({
                  tenancyId,
                  kind: f.get("kind"),
                  amount: f.get("amount"),
                  method: f.get("method"),
                  occurredOn: f.get("occurredOn"),
                  reference: f.get("reference"),
                  note: f.get("note"),
                }),
              () => setOpen(false),
            );
          }}
        >
          <Field id="deposit-kind" label="What happened">
            <NativeSelect id="deposit-kind" name="kind" defaultValue="received">
              {KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="deposit-amount" label="Amount (₹)" error={a.fe("amount")}>
            <Input id="deposit-amount" name="amount" inputMode="decimal" defaultValue={suggested} />
          </Field>
          <Field id="deposit-date" label="Date" error={a.fe("occurredOn")}>
            <Input id="deposit-date" name="occurredOn" type="date" max={today} defaultValue={today} />
          </Field>
          <Field id="deposit-method" label="Method" error={a.fe("method")}>
            <NativeSelect id="deposit-method" name="method" defaultValue="upi">
              <option value="">—</option>
              {MANUAL_PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABELS[m]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="deposit-reference" label="Reference (optional)" error={a.fe("reference")}>
            <Input id="deposit-reference" name="reference" />
          </Field>
          <Field id="deposit-note" label="Note" error={a.fe("note")}>
            <Input id="deposit-note" name="note" placeholder="Required for corrections" />
          </Field>
          <Button type="submit" className="w-fit" disabled={a.pending}>
            Save
          </Button>
        </form>
        <p className="text-muted-foreground text-xs">A deposit is held for the renter: it is a liability, not income. Deductions are made at move-out.</p>
      </Panel>
    </div>
  );
}
