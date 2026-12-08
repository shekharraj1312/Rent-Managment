"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import { INDIAN_STATES } from "@/lib/india";
import { createOrganizationSchema, type CreateOrganizationInput, type CreateOrganizationData } from "./validation";
import { createOrganizationAction, updateOrganizationSettingsAction } from "./actions";

type Props = {
  defaultOwnerName?: string;
  defaultPhone?: string;
  /** "edit" updates the active organization's settings instead of creating one. */
  mode?: "create" | "edit";
  initial?: Partial<CreateOrganizationInput>;
};

export function CreateOrganizationForm({ defaultOwnerName, defaultPhone, mode = "create", initial }: Props) {
  const [saved, setSaved] = useState(false);
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<CreateOrganizationInput, unknown, CreateOrganizationData>({
    resolver: zodResolver(createOrganizationSchema),
    defaultValues: {
      organizationName: "",
      ownerName: defaultOwnerName ?? "",
      city: "",
      state: "Bihar",
      contactPhone: defaultPhone ?? "",
      contactEmail: "",
      ...initial,
    },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    setSaved(false);
    // Server re-validates the raw input; client validation is UX only.
    const res = await (mode === "edit" ? updateOrganizationSettingsAction : createOrganizationAction)(form.getValues());
    if (!res.ok) {
      if (res.fieldErrors) {
        for (const [k, msgs] of Object.entries(res.fieldErrors)) {
          form.setError(k as keyof CreateOrganizationInput, { message: msgs[0] });
        }
      }
      return setServerError(res.error);
    }
    void values;
    if (mode === "edit") {
      setSaved(true);
      router.refresh();
      return;
    }
    router.replace("/dashboard");
    router.refresh();
  });

  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      {serverError && <Alert variant="destructive">{serverError}</Alert>}
      {saved && <Alert>Settings saved.</Alert>}
      <Field id="organizationName" label="Business or landlord name" hint="E.g. “Sharma Properties” or your own name." error={errors.organizationName?.message}>
        <Input autoComplete="organization" {...form.register("organizationName")} />
      </Field>
      <Field id="ownerName" label="Your full name" error={errors.ownerName?.message}>
        <Input autoComplete="name" {...form.register("ownerName")} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="city" label="City" error={errors.city?.message}>
          <Input autoComplete="address-level2" placeholder="Darbhanga" {...form.register("city")} />
        </Field>
        <Field id="state" label="State" error={errors.state?.message}>
          <NativeSelect {...form.register("state")}>
            {INDIAN_STATES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <Field id="contactPhone" label="Contact mobile (optional)" hint="Shown to your tenants on receipts." error={errors.contactPhone?.message}>
        <Input inputMode="tel" autoComplete="tel-national" {...form.register("contactPhone")} />
      </Field>
      <Field id="contactEmail" label="Contact email (optional)" error={errors.contactEmail?.message}>
        <Input type="email" autoComplete="email" {...form.register("contactEmail")} />
      </Field>
      <p className="text-muted-foreground text-sm">Currency: Indian Rupee (₹) · Time zone: India (IST)</p>
      <Button type="submit" disabled={isSubmitting}>
        {mode === "edit" ? (isSubmitting ? "Saving…" : "Save changes") : isSubmitting ? "Creating…" : "Create organization"}
      </Button>
    </form>
  );
}
