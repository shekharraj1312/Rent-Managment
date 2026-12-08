"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import { updateTenancyDetailsAction } from "./actions";

type Values = {
  dueDay: string;
  graceDays: string;
  noticePeriodDays: string;
  escalationPercent: string;
  escalationEveryMonths: string;
  maintenanceArrangement: string;
  agreementReference: string;
  notes: string;
};

/** Editing a tenancy that is no longer a draft: everything except dates and rent. */
export function TenancyDetailsForm({ tenancyId, initial }: { tenancyId: string; initial: Values }) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<Values>({ defaultValues: initial });
  const { errors, isSubmitting } = form.formState;
  const err = (k: keyof Values) => errors[k]?.message;
  const onSubmit = form.handleSubmit(async (v) => {
    setServerError(null);
    const res = await updateTenancyDetailsAction({ ...v, tenancyId });
    if (!res.ok) {
      for (const [k, msgs] of Object.entries(res.fieldErrors ?? {})) if (k in initial) form.setError(k as keyof Values, { message: msgs[0] });
      return setServerError(res.error);
    }
    router.push(`/tenancies/${tenancyId}`);
    router.refresh();
  });
  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      {serverError && <Alert variant="destructive">{serverError}</Alert>}
      <Alert>Dates and rent change through Record notice, Renew or Change rent on the tenancy page, so their history is kept.</Alert>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="dueDay" label="Rent due on day" error={err("dueDay")}>
          <Input inputMode="numeric" {...form.register("dueDay")} />
        </Field>
        <Field id="graceDays" label="Grace days" error={err("graceDays")}>
          <Input inputMode="numeric" {...form.register("graceDays")} />
        </Field>
        <Field id="noticePeriodDays" label="Notice period (days)" error={err("noticePeriodDays")}>
          <Input inputMode="numeric" {...form.register("noticePeriodDays")} />
        </Field>
        <Field id="escalationPercent" label="Rent increase at renewal (%)" error={err("escalationPercent")}>
          <Input inputMode="decimal" {...form.register("escalationPercent")} />
        </Field>
        <Field id="escalationEveryMonths" label="Every (months)" error={err("escalationEveryMonths")}>
          <Input inputMode="numeric" {...form.register("escalationEveryMonths")} />
        </Field>
        <Field id="agreementReference" label="Agreement reference" error={err("agreementReference")}>
          <Input {...form.register("agreementReference")} />
        </Field>
      </div>
      <Field id="maintenanceArrangement" label="Maintenance arrangement" error={err("maintenanceArrangement")}>
        <Input {...form.register("maintenanceArrangement")} />
      </Field>
      <Field id="notes" label="Notes" error={err("notes")}>
        <Textarea rows={3} {...form.register("notes")} />
      </Field>
      <div className="flex gap-3">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving…" : "Save changes"}
        </Button>
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
