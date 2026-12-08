"use client";

import { useState } from "react";
import type { PropertyFormValues } from "./form-values";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import { INDIAN_STATES } from "@/lib/india";
import { AMENITY_SUGGESTIONS, PROPERTY_TYPE_LABELS, PROPERTY_TYPES, SINGLE_UNIT_TYPES } from "./constants";
import { createPropertyAction, updatePropertyAction } from "./actions";

export function PropertyForm({ mode, propertyId, initial }: { mode: "create" | "edit"; propertyId?: string; initial: PropertyFormValues }) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(mode === "edit");
  const form = useForm<PropertyFormValues>({ defaultValues: initial });
  const { errors, isSubmitting } = form.formState;
  const type = useWatch({ control: form.control, name: "type" });

  const onSubmit = form.handleSubmit(async (v) => {
    setServerError(null);
    const extra = v.otherAmenities.split(",").map((s) => s.trim()).filter(Boolean);
    const payload = {
      ...v,
      amenities: [...(v.amenities ?? []), ...extra],
      createSingleUnit: mode === "create" && SINGLE_UNIT_TYPES.includes(v.type) ? v.createSingleUnit : false,
    };
    const res = mode === "create" ? await createPropertyAction(payload) : await updatePropertyAction({ ...payload, propertyId });
    if (!res.ok) {
      for (const [k, msgs] of Object.entries(res.fieldErrors ?? {})) {
        form.setError(k as keyof PropertyFormValues, { message: msgs[0] });
        if (["latitude", "longitude", "description", "ownerName", "ownerPhone", "district"].includes(k)) setShowMore(true);
      }
      return setServerError(res.error);
    }
    const id = mode === "create" ? (res.data as { propertyId: string }).propertyId : propertyId;
    router.push(`/properties/${id}`);
    router.refresh();
  });

  const err = (k: keyof PropertyFormValues) => errors[k]?.message as string | undefined;

  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      {serverError && <Alert variant="destructive">{serverError}</Alert>}
      <Field id="name" label="Property name" hint="Something you'll recognise, e.g. “Laheriasarai House” or “Main Road Shops”." error={err("name")}>
        <Input {...form.register("name")} />
      </Field>
      <Field id="type" label="Type" error={err("type")}>
        <NativeSelect {...form.register("type")}>
          {PROPERTY_TYPES.map((t) => (
            <option key={t} value={t}>
              {PROPERTY_TYPE_LABELS[t]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {mode === "create" && SINGLE_UNIT_TYPES.includes(type) && (
        <label className="flex items-start gap-3 rounded-lg border bg-card p-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-[var(--primary)]" {...form.register("createSingleUnit")} />
          <span>
            <span className="font-medium">Rented as one unit</span>
            <span className="text-muted-foreground block">We&apos;ll create a single unit called “Whole property”. Untick if you rent rooms or floors separately.</span>
          </span>
        </label>
      )}

      <fieldset className="grid gap-4">
        <legend className="mb-2 font-medium">Address</legend>
        <Field id="addressLine1" label="House / building and street" error={err("addressLine1")}>
          <Input autoComplete="address-line1" {...form.register("addressLine1")} />
        </Field>
        <Field id="addressLine2" label="Landmark or second line (optional)" error={err("addressLine2")}>
          <Input autoComplete="address-line2" {...form.register("addressLine2")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="locality" label="Locality / area (optional)" error={err("locality")}>
            <Input {...form.register("locality")} />
          </Field>
          <Field id="city" label="City / town" error={err("city")}>
            <Input autoComplete="address-level2" {...form.register("city")} />
          </Field>
          <Field id="state" label="State" error={err("state")}>
            <NativeSelect {...form.register("state")}>
              {INDIAN_STATES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="pinCode" label="PIN code" error={err("pinCode")}>
            <Input inputMode="numeric" autoComplete="postal-code" maxLength={6} {...form.register("pinCode")} />
          </Field>
        </div>
      </fieldset>

      <fieldset className="grid gap-2">
        <legend className="mb-2 font-medium">Amenities (optional)</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {AMENITY_SUGGESTIONS.map((a) => (
            <label key={a} className="flex items-center gap-2 text-sm">
              <input type="checkbox" value={a} className="size-4 accent-[var(--primary)]" {...form.register("amenities")} />
              {a}
            </label>
          ))}
        </div>
        <Field id="otherAmenities" label="Other amenities" hint="Separate with commas." error={err("amenities")}>
          <Input {...form.register("otherAmenities")} />
        </Field>
      </fieldset>

      {!showMore ? (
        <Button type="button" variant="link" className="h-auto max-w-full justify-start px-0 py-1 text-left whitespace-normal" onClick={() => setShowMore(true)}>
          + More details (owner, description, district, map location)
        </Button>
      ) : (
        <fieldset className="grid gap-4">
          <legend className="mb-2 font-medium">More details (optional)</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="ownerName" label="Owner name" hint="If you manage this property for someone else." error={err("ownerName")}>
              <Input {...form.register("ownerName")} />
            </Field>
            <Field id="ownerPhone" label="Owner mobile" error={err("ownerPhone")}>
              <Input inputMode="tel" {...form.register("ownerPhone")} />
            </Field>
            <Field id="district" label="District" error={err("district")}>
              <Input {...form.register("district")} />
            </Field>
            <div />
            <Field id="latitude" label="Latitude" hint="E.g. 26.152200" error={err("latitude")}>
              <Input inputMode="decimal" {...form.register("latitude")} />
            </Field>
            <Field id="longitude" label="Longitude" hint="E.g. 85.897900" error={err("longitude")}>
              <Input inputMode="decimal" {...form.register("longitude")} />
            </Field>
          </div>
          <Field id="description" label="Description" error={err("description")}>
            <Textarea rows={3} {...form.register("description")} />
          </Field>
        </fieldset>
      )}

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving…" : mode === "create" ? "Add property" : "Save changes"}
        </Button>
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
