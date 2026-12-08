"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import { COMMUNICATION_LABELS, COMMUNICATION_PREFERENCES, VERIFICATION_LABELS, VERIFICATION_STATUSES } from "./constants";
import { emptyRenterValues, type RenterFormValues } from "./form-values";
import { createRenterAction, updateRenterAction } from "./actions";

export function RenterForm({ mode, renterId, initial, returnTo }: { mode: "create" | "edit"; renterId?: string; initial: RenterFormValues; returnTo?: string }) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<RenterFormValues>({ defaultValues: initial });
  const { errors, isSubmitting } = form.formState;
  const err = (k: keyof RenterFormValues) => errors[k]?.message;
  const [ecName, ecPhone] = useWatch({ control: form.control, name: ["emergencyContactName", "emergencyContactPhone"] });

  const onSubmit = form.handleSubmit(async (v) => {
    setServerError(null);
    const res = mode === "create" ? await createRenterAction(v) : await updateRenterAction({ renterId, renter: v });
    if (!res.ok) {
      for (const [k, msgs] of Object.entries(res.fieldErrors ?? {})) {
        if (k in emptyRenterValues) form.setError(k as keyof RenterFormValues, { message: msgs[0] });
      }
      return setServerError(res.error);
    }
    const id = mode === "create" ? (res.data as { renterId: string }).renterId : renterId;
    router.push(returnTo ? returnTo.replace("{renterId}", id!) : `/renters/${id}`);
    router.refresh();
  });

  return (
    <form onSubmit={onSubmit} className="grid gap-6" noValidate>
      {serverError && <Alert variant="destructive">{serverError}</Alert>}
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Basic details</legend>
        <Field id="fullName" label="Full name" error={err("fullName")}>
          <Input autoComplete="off" {...form.register("fullName")} />
        </Field>
        <Field id="phoneNumber" label="Mobile number" hint="Used for rent messages and, later, their renter login." error={err("phoneNumber")}>
          <Input inputMode="tel" placeholder="98765 43210" autoComplete="off" {...form.register("phoneNumber")} />
        </Field>
        <Field id="email" label="Email (optional)" error={err("email")}>
          <Input type="email" autoComplete="off" {...form.register("email")} />
        </Field>
        <Field id="occupation" label="Occupation (optional)" error={err("occupation")}>
          <Input {...form.register("occupation")} />
        </Field>
        <Field id="occupants" label="Number of occupants (optional)" error={err("occupants")}>
          <Input inputMode="numeric" {...form.register("occupants")} />
        </Field>
        <Field id="address" label="Permanent address (optional)" hint="Only if you need it, e.g. for the rent agreement." error={err("address")}>
          <Input {...form.register("address")} />
        </Field>
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Emergency contact (optional)</legend>
        <Field id="emergencyContactName" label="Name" error={err("emergencyContactName")}>
          <Input {...form.register("emergencyContactName")} />
        </Field>
        <Field id="emergencyContactPhone" label="Mobile" error={err("emergencyContactPhone")}>
          <Input inputMode="tel" {...form.register("emergencyContactPhone")} />
        </Field>
        {(ecName || ecPhone) && (
          <div className="sm:col-span-2">
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 size-4 accent-[var(--primary)]" {...form.register("emergencyContactConsent")} />
              <span>The renter agreed that we may store this contact and use it only in an emergency.</span>
            </label>
            {err("emergencyContactConsent") && (
              <p role="alert" className="text-destructive mt-1 text-sm">
                {err("emergencyContactConsent")}
              </p>
            )}
          </div>
        )}
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Messages and verification</legend>
        <Field id="communicationPreference" label="Send rent messages by" error={err("communicationPreference")}>
          <NativeSelect {...form.register("communicationPreference")}>
            {COMMUNICATION_PREFERENCES.map((c) => (
              <option key={c} value={c}>
                {COMMUNICATION_LABELS[c]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="verificationStatus" label="Verification" hint="Your own check, e.g. police verification. Don't store ID numbers here." error={err("verificationStatus")}>
          <NativeSelect {...form.register("verificationStatus")}>
            {VERIFICATION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {VERIFICATION_LABELS[s]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="mt-0.5 size-4 accent-[var(--primary)]" {...form.register("communicationConsent")} />
          <span>The renter agreed to receive rent reminders and receipts.</span>
        </label>
        <Field id="verificationNotes" label="Verification notes (optional)" error={err("verificationNotes")}>
          <Textarea rows={2} {...form.register("verificationNotes")} />
        </Field>
        <Field id="notes" label="Other notes (optional)" error={err("notes")}>
          <Textarea rows={2} {...form.register("notes")} />
        </Field>
      </fieldset>

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving…" : mode === "create" ? "Add renter" : "Save changes"}
        </Button>
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
