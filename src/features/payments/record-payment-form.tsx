"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import { formatInr, parseRupeesToPaise } from "@/lib/money";
import { formatBusinessDate } from "@/lib/business-dates";
import { MANUAL_PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from "@/features/invoices/status";
import { recordPaymentAction } from "./actions";

type OpenInvoice = { id: string; number: string; dueDate: string; balancePaise: string };
type Values = { amount: string; method: string; paidOn: string; reference: string; notes: string; invoiceId: string };

/** Manifest §11.4. Allocation follows the server: chosen invoice first, then oldest due, then advance. */
export function RecordPaymentForm({
  tenancyId,
  today,
  openInvoices,
  creditPaise,
  initialInvoiceId,
}: {
  tenancyId: string;
  today: string;
  openInvoices: OpenInvoice[];
  creditPaise: string;
  initialInvoiceId?: string;
}) {
  const router = useRouter();
  // One key per form: a double tap or a retried request records one payment.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [serverError, setServerError] = useState<string | null>(null);
  const due = openInvoices.reduce((s, i) => s + BigInt(i.balancePaise), 0n);
  const preferred = openInvoices.find((i) => i.id === initialInvoiceId);
  const form = useForm<Values>({
    defaultValues: {
      amount: preferred ? String(BigInt(preferred.balancePaise) / 100n) : due > 0n ? String(due / 100n) : "",
      method: "upi",
      paidOn: today,
      reference: "",
      notes: "",
      invoiceId: preferred?.id ?? "",
    },
  });
  const { errors, isSubmitting } = form.formState;
  const [amount, invoiceId] = useWatch({ control: form.control, name: ["amount", "invoiceId"] });

  const plan = useMemo(() => {
    const p = parseRupeesToPaise(amount ?? "");
    if (p === null || p <= 0n) return null;
    const ordered = [...openInvoices].sort((a, b) => (a.id === invoiceId ? -1 : b.id === invoiceId ? 1 : a.dueDate < b.dueDate ? -1 : 1));
    let left = p;
    const rows: { number: string; amount: bigint; settles: boolean }[] = [];
    for (const i of ordered) {
      if (left <= 0n) break;
      const bal = BigInt(i.balancePaise);
      const take = bal < left ? bal : left;
      rows.push({ number: i.number, amount: take, settles: take === bal });
      left -= take;
    }
    return { rows, advance: left };
  }, [amount, invoiceId, openInvoices]);

  const onSubmit = form.handleSubmit(async (v) => {
    setServerError(null);
    const res = await recordPaymentAction({ ...v, tenancyId, idempotencyKey });
    if (!res.ok) {
      for (const [k, msgs] of Object.entries(res.fieldErrors ?? {})) if (k in v) form.setError(k as keyof Values, { message: msgs[0] });
      return setServerError(res.error);
    }
    router.push(`/receipts/${res.data.receiptId}?recorded=1`);
  });

  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      {serverError && <Alert variant="destructive">{serverError}</Alert>}
      <p className="text-sm">
        Owed now: <strong>{formatInr(due)}</strong>
        {BigInt(creditPaise) > 0n && <span className="text-muted-foreground"> · advance already held {formatInr(BigInt(creditPaise))}</span>}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="amount" label="Amount received (₹)" error={errors.amount?.message}>
          <Input inputMode="decimal" autoComplete="off" {...form.register("amount")} />
        </Field>
        <Field id="paidOn" label="Date received" error={errors.paidOn?.message}>
          <Input type="date" max={today} {...form.register("paidOn")} />
        </Field>
        <Field id="method" label="How was it paid?" error={errors.method?.message}>
          <NativeSelect {...form.register("method")}>
            {MANUAL_PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_METHOD_LABELS[m]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="reference" label="Reference (optional)" hint="UPI/UTR number or cheque number." error={errors.reference?.message}>
          <Input autoComplete="off" {...form.register("reference")} />
        </Field>
        {openInvoices.length > 1 && (
          <Field id="invoiceId" label="Pay this invoice first (optional)" error={errors.invoiceId?.message}>
            <NativeSelect {...form.register("invoiceId")}>
              <option value="">Oldest due first</option>
              {openInvoices.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.number} · due {formatBusinessDate(i.dueDate)} · {formatInr(BigInt(i.balancePaise))}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        <Field id="notes" label="Note (optional)" error={errors.notes?.message}>
          <Input {...form.register("notes")} />
        </Field>
      </div>

      {plan && (
        <div className="bg-muted/50 rounded-lg border p-3 text-sm" aria-live="polite">
          <p className="mb-1 font-medium">This payment will go to</p>
          <ul className="grid gap-0.5">
            {plan.rows.map((r) => (
              <li key={r.number}>
                {r.number}: {formatInr(r.amount)} {r.settles ? "(paid in full)" : "(part payment)"}
              </li>
            ))}
            {plan.advance > 0n && <li>{formatInr(plan.advance)} kept as advance for the next rent</li>}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Recording…" : "Record payment"}
        </Button>
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">The payment will be marked as recorded manually by you, with the time. A receipt is created straight away.</p>
    </form>
  );
}
