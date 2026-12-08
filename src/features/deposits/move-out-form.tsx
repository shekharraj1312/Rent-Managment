"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import { formatInr, parseRupeesToPaise } from "@/lib/money";
import { formatBusinessDate } from "@/lib/business-dates";
import { MANUAL_PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from "@/features/invoices/status";
import { moveOutAction, moveOutPreviewAction } from "./actions";

type Preview = {
  voided: string[];
  finalInvoices: { number: string; periodStart: string; totalPaise: string }[];
  open: { number: string; dueDate: string; balancePaise: string }[];
  duePaise: string;
  creditPaise: string;
  depositHeldPaise: string;
};

/** Manifest §11.5 as one screen: date → statement → deductions → refund → confirm. */
export function MoveOutForm({ tenancyId, today, defaultDate }: { tenancyId: string; today: string; defaultDate: string }) {
  const router = useRouter();
  const [date, setDate] = useState(defaultDate);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[] | undefined>>({});
  const [deductions, setDeductions] = useState<{ description: string; amount: string }[]>([]);
  const [applyToDues, setApplyToDues] = useState(true);
  const [refundMethod, setRefundMethod] = useState("upi");
  const [refundReference, setRefundReference] = useState("");
  const [notes, setNotes] = useState("");
  const [handover, setHandover] = useState(false);
  const [pending, start] = useTransition();

  const load = () =>
    start(async () => {
      setError(null);
      const res = await moveOutPreviewAction({ tenancyId, moveOutDate: date });
      if (!res.ok) {
        setPreview(null);
        return setError(res.error);
      }
      setPreview(res.data);
    });

  const held = BigInt(preview?.depositHeldPaise ?? "0");
  const due = BigInt(preview?.duePaise ?? "0");
  const credit = BigInt(preview?.creditPaise ?? "0");
  const deductionTotal = deductions.reduce((s, d) => s + (parseRupeesToPaise(d.amount) ?? 0n), 0n);
  const afterDeductions = held - deductionTotal;
  const applied = applyToDues && afterDeductions > 0n ? (afterDeductions < due ? afterDeductions : due) : 0n;
  const refund = (afterDeductions > 0n ? afterDeductions - applied : 0n) + credit;
  const stillOwed = due - applied;

  const submit = () =>
    start(async () => {
      setError(null);
      setFieldErrors({});
      const res = await moveOutAction({
        tenancyId,
        moveOutDate: date,
        handoverComplete: handover,
        notes,
        deductions,
        applyDepositToDues: applyToDues,
        refundMethod: refund > 0n ? refundMethod : "",
        refundReference,
      });
      if (!res.ok) {
        setFieldErrors(res.fieldErrors ?? {});
        return setError(res.error);
      }
      router.push(`/tenancies/${tenancyId}?movedOut=1`);
      router.refresh();
    });

  return (
    <div className="grid gap-6">
      {error && <Alert variant="destructive">{error}</Alert>}
      <section className="grid gap-3">
        <h2 className="font-semibold">1. Move-out date</h2>
        <div className="flex flex-wrap items-end gap-3">
          <Field id="moveOutDate" label="Date the unit was handed back" error={fieldErrors.moveOutDate?.[0]}>
            <Input
              id="moveOutDate"
              type="date"
              max={today}
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setPreview(null);
              }}
            />
          </Field>
          <Button type="button" variant="outline" onClick={load} disabled={pending || !date}>
            {preview ? "Recalculate" : "Prepare final statement"}
          </Button>
        </div>
      </section>

      {preview && (
        <>
          <section className="grid gap-2">
            <h2 className="font-semibold">2. Final statement</h2>
            {preview.voided.length > 0 && <p className="text-sm">Invoices for after the move-out will be voided: {preview.voided.join(", ")}.</p>}
            {preview.finalInvoices.length > 0 && (
              <p className="text-sm">
                Rent up to {formatBusinessDate(date)} will be billed:{" "}
                {preview.finalInvoices.map((i) => `${formatBusinessDate(i.periodStart)} (${formatInr(BigInt(i.totalPaise))})`).join(", ")}.
              </p>
            )}
            {preview.open.length === 0 ? (
              <p className="text-sm">Nothing is owed.</p>
            ) : (
              <ul className="divide-y rounded-lg border text-sm">
                {preview.open.map((i) => (
                  <li key={i.number} className="flex justify-between px-3 py-2">
                    <span>
                      {i.number} · due {formatBusinessDate(i.dueDate)}
                    </span>
                    <span className="font-medium">{formatInr(BigInt(i.balancePaise))}</span>
                  </li>
                ))}
              </ul>
            )}
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Owed</dt>
              <dd>{formatInr(due)}</dd>
              <dt className="text-muted-foreground">Deposit held</dt>
              <dd>{formatInr(held)}</dd>
              {credit > 0n && (
                <>
                  <dt className="text-muted-foreground">Advance held</dt>
                  <dd>{formatInr(credit)}</dd>
                </>
              )}
            </dl>
          </section>

          <section className="grid gap-3">
            <h2 className="font-semibold">3. Deductions from the deposit</h2>
            <p className="text-muted-foreground text-sm">Only what was agreed with the renter, e.g. damage beyond normal wear. Each needs a note.</p>
            {deductions.map((d, i) => (
              <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_10rem_auto]">
                <Field id={`deduction-${i}`} label="For" error={fieldErrors[`deductions.${i}.description`]?.[0]}>
                  <Input
                    id={`deduction-${i}`}
                    value={d.description}
                    onChange={(e) => setDeductions(deductions.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))}
                  />
                </Field>
                <Field id={`deduction-amount-${i}`} label="Amount (₹)" error={fieldErrors[`deductions.${i}.amount`]?.[0]}>
                  <Input
                    id={`deduction-amount-${i}`}
                    inputMode="decimal"
                    value={d.amount}
                    onChange={(e) => setDeductions(deductions.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                  />
                </Field>
                <Button type="button" variant="ghost" size="icon" aria-label="Remove deduction" onClick={() => setDeductions(deductions.filter((_, j) => j !== i))}>
                  <Trash2 aria-hidden />
                </Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => setDeductions([...deductions, { description: "", amount: "" }])}>
              <Plus aria-hidden /> Add deduction
            </Button>
            {due > 0n && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={applyToDues} onChange={(e) => setApplyToDues(e.target.checked)} className="size-4" />
                Settle unpaid rent from the deposit
              </label>
            )}
          </section>

          <section className="grid gap-3">
            <h2 className="font-semibold">4. Refund and handover</h2>
            <dl className="bg-muted/50 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 rounded-lg border p-3 text-sm" aria-live="polite">
              <dt className="text-muted-foreground">Deductions</dt>
              <dd>{formatInr(deductionTotal)}</dd>
              <dt className="text-muted-foreground">Applied to unpaid rent</dt>
              <dd>{formatInr(applied)}</dd>
              <dt className="font-medium">Refund to renter</dt>
              <dd className="font-semibold">{formatInr(refund)}</dd>
              {stillOwed > 0n && (
                <>
                  <dt className="text-destructive">Still owed after move-out</dt>
                  <dd className="text-destructive">{formatInr(stillOwed)}</dd>
                </>
              )}
            </dl>
            {deductionTotal > held && <Alert variant="destructive">Deductions are more than the deposit held.</Alert>}
            {refund > 0n && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field id="refundMethod" label="Refund paid by">
                  <NativeSelect id="refundMethod" value={refundMethod} onChange={(e) => setRefundMethod(e.target.value)}>
                    {MANUAL_PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {PAYMENT_METHOD_LABELS[m]}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field id="refundReference" label="Refund reference (optional)">
                  <Input id="refundReference" value={refundReference} onChange={(e) => setRefundReference(e.target.value)} />
                </Field>
              </div>
            )}
            <Field id="moveOutNotes" label="Inspection notes (optional)">
              <Textarea id="moveOutNotes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Condition of the unit, meter readings, keys returned…" />
            </Field>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={handover} onChange={(e) => setHandover(e.target.checked)} className="mt-0.5 size-4" />
              <span>The renter has handed back the unit and keys. The unit will be marked vacant.</span>
            </label>
            {fieldErrors.handoverComplete && <p className="text-destructive text-sm">{fieldErrors.handoverComplete[0]}</p>}
            <Button type="button" className="w-fit" onClick={submit} disabled={pending || deductionTotal > held}>
              {pending ? "Saving…" : "Complete move-out"}
            </Button>
          </section>
        </>
      )}
    </div>
  );
}
