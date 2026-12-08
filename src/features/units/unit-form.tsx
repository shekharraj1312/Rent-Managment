"use client";

import { useState } from "react";
import { emptyUnitValues, type UnitFormValues } from "./form-values";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import { AREA_UNIT_LABELS, AREA_UNITS, FURNISHING_LABELS, FURNISHINGS, UNIT_CONFIGURATIONS } from "./constants";
import { createUnitAction, updateUnitAction } from "./actions";

export function UnitForm({
  mode,
  propertyId,
  unitId,
  initial,
  addAnother,
}: {
  mode: "create" | "edit";
  propertyId?: string;
  unitId?: string;
  initial: UnitFormValues;
  addAnother?: boolean;
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [savedName, setSavedName] = useState<string | null>(null);
  const form = useForm<UnitFormValues>({ defaultValues: initial });
  const { errors, isSubmitting } = form.formState;
  const err = (k: keyof UnitFormValues) => errors[k]?.message;

  async function save(v: UnitFormValues, another: boolean) {
    setServerError(null);
    setSavedName(null);
    const unit = { ...v, areaUnit: v.area ? v.areaUnit : "" };
    const res = mode === "create" ? await createUnitAction({ propertyId, unit }) : await updateUnitAction({ unitId, unit });
    if (!res.ok) {
      for (const [k, msgs] of Object.entries(res.fieldErrors ?? {})) {
        if (k in emptyUnitValues) form.setError(k as keyof UnitFormValues, { message: msgs[0] });
      }
      return setServerError(res.error);
    }
    if (another) {
      setSavedName(v.name);
      form.reset({ ...emptyUnitValues, configuration: v.configuration, floor: v.floor, furnishing: v.furnishing, expectedRent: v.expectedRent, defaultDeposit: v.defaultDeposit });
      form.setFocus("name");
      router.refresh();
      return;
    }
    const id = mode === "create" ? (res.data as { unitId: string }).unitId : unitId;
    router.push(`/units/${id}`);
    router.refresh();
  }

  return (
    <form onSubmit={form.handleSubmit((v) => save(v, false))} className="grid gap-5" noValidate>
      {serverError && <Alert variant="destructive">{serverError}</Alert>}
      {savedName && <Alert variant="success">Saved “{savedName}”. Add the next one.</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="name" label="Unit name or number" hint="E.g. “Flat 101”, “Ground floor”, “Shop 3”." error={err("name")}>
          <Input {...form.register("name")} />
        </Field>
        <Field id="configuration" label="Configuration (optional)" error={err("configuration")}>
          <Input list="unit-configurations" placeholder="2 BHK" {...form.register("configuration")} />
        </Field>
        <datalist id="unit-configurations">
          {UNIT_CONFIGURATIONS.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <Field id="floor" label="Floor (optional)" hint="E.g. Ground, 1, 2" error={err("floor")}>
          <Input {...form.register("floor")} />
        </Field>
        <Field id="furnishing" label="Furnishing" error={err("furnishing")}>
          <NativeSelect {...form.register("furnishing")}>
            {FURNISHINGS.map((f) => (
              <option key={f} value={f}>
                {FURNISHING_LABELS[f]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="expectedRent" label="Expected monthly rent (₹, optional)" error={err("expectedRent")}>
          <Input inputMode="decimal" placeholder="8000" {...form.register("expectedRent")} />
        </Field>
        <Field id="defaultDeposit" label="Usual security deposit (₹, optional)" error={err("defaultDeposit")}>
          <Input inputMode="decimal" placeholder="16000" {...form.register("defaultDeposit")} />
        </Field>
        <Field id="area" label="Area (optional)" error={err("area")}>
          <Input inputMode="decimal" {...form.register("area")} />
        </Field>
        <Field id="areaUnit" label="Area unit" error={err("areaUnit")}>
          <NativeSelect {...form.register("areaUnit")}>
            {AREA_UNITS.map((a) => (
              <option key={a} value={a}>
                {AREA_UNIT_LABELS[a]}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <Field id="notes" label="Notes (optional)" error={err("notes")}>
        <Textarea rows={3} {...form.register("notes")} />
      </Field>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving…" : mode === "create" ? "Add unit" : "Save changes"}
        </Button>
        {mode === "create" && addAnother && (
          <Button type="button" variant="secondary" disabled={isSubmitting} onClick={form.handleSubmit((v) => save(v, true))}>
            Save and add another
          </Button>
        )}
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
