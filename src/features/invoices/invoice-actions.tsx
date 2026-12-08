"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import { Panel, useAction } from "@/components/forms/action-panel";
import { adjustInvoiceAction, createChargeInvoiceAction, generateDueInvoicesAction, voidInvoiceAction } from "./actions";

/** Corrections on one invoice: adjustment lines, or void when nothing is paid. */
export function InvoiceActions({ invoiceId, canAdjust, canVoid, hasPayments }: { invoiceId: string; canAdjust: boolean; canVoid: boolean; hasPayments: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const a = useAction();
  const toggle = (k: string) => setOpen(open === k ? null : k);
  return (
    <div className="grid gap-2">
      {a.error && <Alert variant="destructive">{a.error}</Alert>}
      {canAdjust && (
        <Panel title="Adjust amount" open={open === "adjust"} onToggle={() => toggle("adjust")}>
          <form
            className="grid gap-3 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              a.run(() => adjustInvoiceAction({ invoiceId, direction: f.get("direction"), amount: f.get("amount"), description: f.get("description") }), () => setOpen(null));
            }}
          >
            <Field id="direction" label="Type">
              <NativeSelect name="direction" defaultValue="credit">
                <option value="credit">Reduce (discount, waiver)</option>
                <option value="charge">Add (extra charge)</option>
              </NativeSelect>
            </Field>
            <Field id="adjust-amount" label="Amount (₹)" error={a.fe("amount")}>
              <Input id="adjust-amount" name="amount" inputMode="decimal" />
            </Field>
            <Field id="description" label="Reason" error={a.fe("description")}>
              <Input name="description" placeholder="e.g. Repair cost paid by renter" />
            </Field>
            <Button type="submit" className="w-fit" disabled={a.pending}>
              Save adjustment
            </Button>
          </form>
          <p className="text-muted-foreground text-xs">The original amount stays on the invoice; the adjustment is added as its own line.</p>
        </Panel>
      )}
      {canVoid && (
        <Panel title="Void invoice" tone="danger" open={open === "void"} onToggle={() => toggle("void")}>
          {hasPayments ? (
            <p className="text-sm">Money has been applied to this invoice. Reverse those payments first, or adjust the amount instead.</p>
          ) : (
            <form
              className="grid gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                a.run(() => voidInvoiceAction({ invoiceId, reason: f.get("reason") }), () => setOpen(null));
              }}
            >
              <Field id="void-reason" label="Reason" error={a.fe("reason")}>
                <Input id="void-reason" name="reason" placeholder="e.g. Wrong rent entered" />
              </Field>
              <p className="text-muted-foreground text-xs">The invoice is kept, marked void. A rent month can then be issued again with Create due invoices.</p>
              <Button type="submit" variant="destructive" className="w-fit" disabled={a.pending}>
                Void invoice
              </Button>
            </form>
          )}
        </Panel>
      )}
    </div>
  );
}

/** Tenancy-level billing: create due invoices now, or add a one-off charge. */
export function TenancyBillingActions({ tenancyId, today, canGenerate }: { tenancyId: string; today: string; canGenerate: boolean }) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const a = useAction();
  return (
    <div className="grid gap-2">
      {a.error && <Alert variant="destructive">{a.error}</Alert>}
      {notice && <Alert>{notice}</Alert>}
      <div className="flex flex-wrap gap-2">
        {canGenerate && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={a.pending}
            onClick={() =>
              a.run(async () => {
                const res = await generateDueInvoicesAction({ tenancyId });
                if (res.ok) setNotice(res.data.created ? `${res.data.created} invoice${res.data.created === 1 ? "" : "s"} created.` : "No new invoices are due yet.");
                return res;
              })
            }
          >
            Create due invoices
          </Button>
        )}
        <Button type="button" variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
          Add a charge
        </Button>
      </div>
      {open && (
        <form
          className="grid gap-3 rounded-lg border p-3 sm:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            a.run(() => createChargeInvoiceAction({ tenancyId, description: f.get("description"), amount: f.get("amount"), dueDate: f.get("dueDate") }), () => setOpen(false));
          }}
        >
          <Field id="charge-description" label="What for" error={a.fe("description")}>
            <Input id="charge-description" name="description" placeholder="e.g. Electricity, Nov" />
          </Field>
          <Field id="charge-amount" label="Amount (₹)" error={a.fe("amount")}>
            <Input id="charge-amount" name="amount" inputMode="decimal" />
          </Field>
          <Field id="charge-due" label="Due date" error={a.fe("dueDate")}>
            <Input id="charge-due" name="dueDate" type="date" min={today} defaultValue={today} />
          </Field>
          <Button type="submit" className="w-fit" disabled={a.pending}>
            Create charge invoice
          </Button>
        </form>
      )}
    </div>
  );
}
