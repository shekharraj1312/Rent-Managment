"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import { Panel, useAction } from "@/components/forms/action-panel";
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABELS } from "./categories";
import { createExpenseAction, voidExpenseAction } from "./actions";

const METHODS = [
  ["", "Not recorded"],
  ["cash", "Cash"],
  ["upi", "UPI"],
  ["bank_transfer", "Bank transfer"],
  ["cheque", "Cheque"],
  ["other", "Other"],
] as const;

export function NewExpenseForm({
  properties,
  units,
  today,
  defaults,
}: {
  properties: { id: string; name: string }[];
  units: { id: string; name: string; propertyId: string }[];
  today: string;
  defaults: { propertyId?: string; unitId?: string; ticketId?: string };
}) {
  const a = useAction();
  const router = useRouter();
  const [propertyId, setPropertyId] = useState(defaults.propertyId ?? (properties.length === 1 ? properties[0]!.id : ""));
  const unitChoices = units.filter((u) => u.propertyId === propertyId);
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        a.run(async () => {
          const res = await createExpenseAction(Object.fromEntries(f));
          if (res.ok) router.push(defaults.ticketId ? `/maintenance/${defaults.ticketId}` : "/expenses");
          return res;
        });
      }}
    >
      {a.error && <Alert variant="destructive">{a.error}</Alert>}
      {defaults.ticketId && <input type="hidden" name="maintenanceTicketId" value={defaults.ticketId} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="propertyId" label="Property" error={a.fe("propertyId")}>
          <NativeSelect name="propertyId" value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
            <option value="">Choose a property</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="unitId" label="Unit (optional)" error={a.fe("unitId")}>
          <NativeSelect name="unitId" defaultValue={defaults.unitId ?? ""} key={propertyId} disabled={!propertyId}>
            <option value="">Whole property</option>
            {unitChoices.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="category" label="Category" error={a.fe("category")}>
          <NativeSelect name="category" defaultValue={defaults.ticketId ? "repairs" : ""}>
            <option value="">Choose</option>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {EXPENSE_CATEGORY_LABELS[c]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="amount" label="Amount (₹)" error={a.fe("amount")}>
          <Input name="amount" inputMode="decimal" placeholder="e.g. 1,500" autoComplete="off" />
        </Field>
        <Field id="expenseDate" label="Date paid" error={a.fe("expenseDate")}>
          <Input name="expenseDate" type="date" max={today} defaultValue={today} />
        </Field>
        <Field id="method" label="Paid by (optional)" error={a.fe("method")}>
          <NativeSelect name="method" defaultValue="">
            {METHODS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="payee" label="Paid to (optional)" error={a.fe("payee")}>
          <Input name="payee" maxLength={120} placeholder="e.g. Ramesh Plumber" />
        </Field>
        <Field id="reference" label="Reference (optional)" hint="Bill number, UPI reference, cheque number." error={a.fe("reference")}>
          <Input name="reference" maxLength={100} />
        </Field>
      </div>
      <Field id="description" label="Notes (optional)" error={a.fe("description")}>
        <Input name="description" maxLength={500} />
      </Field>
      <Button type="submit" className="w-fit" disabled={a.pending}>
        {a.pending ? "Saving…" : "Save expense"}
      </Button>
    </form>
  );
}

export function VoidExpense({ expenseId }: { expenseId: string }) {
  const [open, setOpen] = useState(false);
  const a = useAction();
  return (
    <div className="grid gap-2">
      {a.error && <Alert variant="destructive">{a.error}</Alert>}
      <Panel title="Void this expense" tone="danger" open={open} onToggle={() => setOpen(!open)}>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            a.run(() => voidExpenseAction({ expenseId, reason: f.get("reason") }), () => setOpen(false));
          }}
        >
          <p className="text-sm">Expenses are never edited or deleted. Void a wrong entry (it stays in the history) and record the correct one.</p>
          <Field id={`void-${expenseId}`} label="Reason" error={a.fe("reason")}>
            <Input name="reason" placeholder="e.g. Entered twice" />
          </Field>
          <Button type="submit" variant="destructive" className="w-fit" disabled={a.pending}>
            Void expense
          </Button>
        </form>
      </Panel>
    </div>
  );
}
