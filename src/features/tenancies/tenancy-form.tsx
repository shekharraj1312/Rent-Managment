"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import { firstPeriodPreview } from "@/lib/billing";
import { addDays, addMonths, formatBusinessDate, isBusinessDate, todayIST } from "@/lib/business-dates";
import { formatInr, parseRupeesToPaise } from "@/lib/money";
import { formatIndianMobile } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { emptyTenancyValues, type TenancyFormValues } from "./form-values";
import { createTenancyAction, updateDraftAction } from "./actions";

type UnitOption = { id: string; name: string; status: string; propertyName: string; expectedRentPaise: string | null; defaultDepositPaise: string | null };
type RenterOption = { id: string; fullName: string; phoneNumber: string };

const KEYS = Object.keys(emptyTenancyValues()) as (keyof TenancyFormValues)[];

export function TenancyForm({
  mode,
  tenancyId,
  initial,
  units = [],
  renterOptions = [],
  canActivate,
}: {
  mode: "create" | "edit";
  tenancyId?: string;
  initial: TenancyFormValues;
  units?: UnitOption[];
  renterOptions?: RenterOption[];
  canActivate: boolean;
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<TenancyFormValues>({ defaultValues: initial });
  const { errors, isSubmitting } = form.formState;
  const err = (k: keyof TenancyFormValues) => errors[k]?.message;
  const [renterMode, startDate, rent, billingPeriod, firstPeriodRule, dueDay, unitId] = useWatch({
    control: form.control,
    name: ["renterMode", "startDate", "rent", "billingPeriod", "firstPeriodRule", "dueDay", "unitId"],
  });

  const preview = useMemo(() => {
    const rentPaise = rent ? parseRupeesToPaise(rent) : null;
    const day = Number(dueDay);
    if (!isBusinessDate(startDate) || !rentPaise || rentPaise <= 0n || !Number.isInteger(day) || day < 1 || day > 31) return null;
    return firstPeriodPreview({ startDate, rentPaise, billingPeriod, firstPeriodRule, dueDay: day });
  }, [startDate, rent, billingPeriod, firstPeriodRule, dueDay]);
  const midMonth = isBusinessDate(startDate) && !startDate.endsWith("-01") && billingPeriod === "calendar_month";

  async function save(v: TenancyFormValues, activate: boolean) {
    setServerError(null);
    const res = mode === "create" ? await createTenancyAction({ ...v, activate }) : await updateDraftAction({ ...v, tenancyId });
    if (!res.ok) {
      for (const [k, msgs] of Object.entries(res.fieldErrors ?? {})) {
        if ((KEYS as string[]).includes(k)) form.setError(k as keyof TenancyFormValues, { message: msgs[0] });
      }
      return setServerError(res.error);
    }
    const id = mode === "create" ? (res.data as { tenancyId: string }).tenancyId : tenancyId;
    router.push(`/tenancies/${id}`);
    router.refresh();
  }

  function onUnitChange(id: string) {
    const u = units.find((x) => x.id === id);
    if (!u) return;
    // Prefill from the unit's usual terms, without overwriting what was typed.
    if (!form.getValues("rent") && u.expectedRentPaise) form.setValue("rent", String(Number(BigInt(u.expectedRentPaise) / 100n)));
    if (!form.getValues("deposit") && u.defaultDepositPaise) form.setValue("deposit", String(Number(BigInt(u.defaultDepositPaise) / 100n)));
  }

  const selectedUnit = units.find((u) => u.id === unitId);
  const byProperty = units.reduce<Record<string, UnitOption[]>>((acc, u) => ((acc[u.propertyName] ??= []).push(u), acc), {});

  return (
    <form onSubmit={form.handleSubmit((v) => save(v, false))} className="grid gap-6" noValidate>
      {serverError && <Alert variant="destructive">{serverError}</Alert>}

      {mode === "create" && (
        <>
          <fieldset className="grid gap-4">
            <legend className="mb-2 text-sm font-semibold">Unit</legend>
            <Field id="unitId" label="Property and unit" error={err("unitId")}>
              <NativeSelect {...form.register("unitId", { onChange: (e) => onUnitChange(e.target.value) })}>
                <option value="">Choose a unit…</option>
                {Object.entries(byProperty).map(([property, list]) => (
                  <optgroup key={property} label={property}>
                    {list.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} · {property}
                        {u.status !== "vacant" ? ` (${u.status})` : ""}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </NativeSelect>
            </Field>
            {selectedUnit && selectedUnit.status !== "vacant" && (
              <p className="text-muted-foreground text-sm">
                This unit is {selectedUnit.status}. You can still add a tenancy for dates after the current one ends.
              </p>
            )}
          </fieldset>

          <fieldset className="grid gap-4">
            <legend className="mb-2 text-sm font-semibold">Main renter</legend>
            <div role="radiogroup" aria-label="Renter" className="bg-muted grid grid-cols-2 gap-1 rounded-lg p-1 sm:w-96">
              {(["new", "existing"] as const).map((m) => (
                <label
                  key={m}
                  className={cn(
                    "flex cursor-pointer items-center justify-center rounded-md px-3 py-2 text-sm font-medium",
                    renterMode === m ? "bg-card shadow-sm" : "text-muted-foreground",
                  )}
                >
                  <input type="radio" value={m} className="sr-only" {...form.register("renterMode")} />
                  {m === "new" ? "New renter" : "Existing renter"}
                </label>
              ))}
            </div>
            {renterMode === "existing" ? (
              <Field id="renterId" label="Renter" error={err("renterId")}>
                <NativeSelect {...form.register("renterId")}>
                  <option value="">Choose a renter…</option>
                  {renterOptions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.fullName} · {formatIndianMobile(r.phoneNumber)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            ) : (
              <div className="grid gap-4 sm:grid-cols-3">
                <Field id="newRenterName" label="Full name" error={err("newRenterName")}>
                  <Input autoComplete="off" {...form.register("newRenterName")} />
                </Field>
                <Field id="newRenterPhone" label="Mobile number" error={err("newRenterPhone")}>
                  <Input inputMode="tel" placeholder="98765 43210" autoComplete="off" {...form.register("newRenterPhone")} />
                </Field>
                <Field id="newRenterEmail" label="Email (optional)" error={err("newRenterEmail")}>
                  <Input type="email" autoComplete="off" {...form.register("newRenterEmail")} />
                </Field>
              </div>
            )}
          </fieldset>
        </>
      )}

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Dates</legend>
        <Field id="startDate" label="Start date" error={err("startDate")}>
          <Input type="date" {...form.register("startDate")} />
        </Field>
        <Field id="endDate" label="End date (optional)" hint="Leave empty for month-to-month." error={err("endDate")}>
          <Input type="date" {...form.register("endDate")} />
        </Field>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          {[11, 12, 24].map((m) => (
            <Button
              key={m}
              type="button"
              variant="outline"
              size="sm"
              disabled={!isBusinessDate(startDate)}
              onClick={() => form.setValue("endDate", addDays(addMonths(startDate, m), -1), { shouldDirty: true })}
            >
              {m} months
            </Button>
          ))}
        </div>
        {isBusinessDate(startDate) && startDate < todayIST().slice(0, 8) + "01" && (
          <Field
            id="billingStartsOn"
            label="Start billing from (optional)"
            hint="This tenancy began earlier. Months before this date won't be invoiced, e.g. the 1st of this month."
            error={err("billingStartsOn")}
          >
            <Input type="date" {...form.register("billingStartsOn")} />
          </Field>
        )}
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-3">
        <legend className="mb-2 text-sm font-semibold">Rent and deposit</legend>
        <Field id="rent" label="Monthly rent (₹)" error={err("rent")}>
          <Input inputMode="decimal" placeholder="7500" {...form.register("rent")} />
        </Field>
        <Field id="maintenanceCharge" label="Monthly maintenance (₹, optional)" error={err("maintenanceCharge")}>
          <Input inputMode="decimal" {...form.register("maintenanceCharge")} />
        </Field>
        <Field id="deposit" label="Security deposit agreed (₹)" error={err("deposit")}>
          <Input inputMode="decimal" placeholder="15000" {...form.register("deposit")} />
        </Field>
        <Field id="dueDay" label="Rent due on day" hint="If a month is shorter, the last day." error={err("dueDay")}>
          <Input inputMode="numeric" {...form.register("dueDay")} />
        </Field>
        <Field id="graceDays" label="Grace days" error={err("graceDays")}>
          <Input inputMode="numeric" {...form.register("graceDays")} />
        </Field>
        <Field id="billingPeriod" label="Billing period" error={err("billingPeriod")}>
          <NativeSelect {...form.register("billingPeriod")}>
            <option value="calendar_month">Calendar month (1st to last day)</option>
            <option value="anniversary">From the start date each month</option>
          </NativeSelect>
        </Field>
        {midMonth && (
          <Field id="firstPeriodRule" label="First, partial month" error={err("firstPeriodRule")}>
            <NativeSelect {...form.register("firstPeriodRule")}>
              <option value="prorate">Charge for the days stayed</option>
              <option value="full">Charge the full month</option>
              <option value="skip">Don&apos;t charge it</option>
            </NativeSelect>
          </Field>
        )}
      </fieldset>

      {preview && (
        <div className="bg-accent/40 rounded-lg border p-3 text-sm" aria-live="polite">
          <p className="font-medium">First bill</p>
          <p>
            {formatInr(preview.amountPaise)} for {formatBusinessDate(preview.periodStart)} – {formatBusinessDate(preview.periodEnd)}
            {preview.amountPaise > 0n && <>, due {formatBusinessDate(preview.dueDate)}</>}.
          </p>
          <p className="text-muted-foreground">
            {preview.note}
            {preview.proration && rent && ` ${formatInr(parseRupeesToPaise(rent) ?? 0n)} × ${preview.proration.days} ÷ ${preview.proration.daysInMonth}.`} Bills
            are generated from Milestone 4.
          </p>
        </div>
      )}

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Agreement</legend>
        <Field id="noticePeriodDays" label="Notice period (days)" error={err("noticePeriodDays")}>
          <Input inputMode="numeric" {...form.register("noticePeriodDays")} />
        </Field>
        <Field id="agreementReference" label="Agreement reference (optional)" hint="E.g. stamp paper or registration number." error={err("agreementReference")}>
          <Input {...form.register("agreementReference")} />
        </Field>
        <Field id="escalationPercent" label="Rent increase at renewal (%, optional)" error={err("escalationPercent")}>
          <Input inputMode="decimal" placeholder="5" {...form.register("escalationPercent")} />
        </Field>
        <Field id="escalationEveryMonths" label="Every (months)" error={err("escalationEveryMonths")}>
          <Input inputMode="numeric" placeholder="11" {...form.register("escalationEveryMonths")} />
        </Field>
        <Field id="maintenanceArrangement" label="Maintenance arrangement (optional)" hint="Who pays for what, e.g. electricity by meter." error={err("maintenanceArrangement")}>
          <Input {...form.register("maintenanceArrangement")} />
        </Field>
        <Field id="notes" label="Notes (optional)" error={err("notes")}>
          <Textarea rows={2} {...form.register("notes")} />
        </Field>
      </fieldset>

      <div className="flex flex-wrap gap-3">
        {mode === "create" && canActivate && (
          <Button type="button" disabled={isSubmitting} onClick={form.handleSubmit((v) => save(v, true))}>
            {isSubmitting ? "Saving…" : "Save and activate"}
          </Button>
        )}
        <Button type="submit" variant={mode === "create" && canActivate ? "outline" : "default"} disabled={isSubmitting}>
          {mode === "create" ? "Save as draft" : isSubmitting ? "Saving…" : "Save changes"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
