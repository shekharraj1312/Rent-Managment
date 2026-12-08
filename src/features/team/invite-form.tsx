"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import { normalizeIndianMobile } from "@/lib/phone";
import { ROLE_LABELS, type OrgRole } from "@/lib/roles";
import { createInvitationAction } from "./actions";
import { InviteLinkPanel } from "./share-link";

const ROLE_HELP: Record<OrgRole, string> = {
  owner: "Full control, including the team and organization settings.",
  admin: "Manages everything except deleting the organization.",
  property_manager: "Day-to-day work on the properties you assign to them.",
  accountant: "Rent, payments, expenses and reports. No tenant ID documents.",
};

export function InviteForm({ assignableRoles }: { assignableRoles: OrgRole[] }) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [result, setResult] = useState<{ url: string; message: string; phone: string | null; emailed: boolean } | null>(null);
  const form = useForm<{ contact: string; role: OrgRole }>({ defaultValues: { contact: "", role: "property_manager" } });
  const role = useWatch({ control: form.control, name: "role" });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (v) => {
    setServerError(null);
    setResult(null);
    const res = await createInvitationAction(v);
    if (!res.ok) {
      if (res.fieldErrors?.contact) form.setError("contact", { message: res.fieldErrors.contact[0] });
      return setServerError(res.error);
    }
    const phone = res.data.channel === "phone" ? normalizeIndianMobile(v.contact) : null;
    setResult({
      url: res.data.url,
      phone,
      emailed: res.data.emailed,
      message: `You're invited to join ${res.data.organizationName} on RentEase as ${ROLE_LABELS[v.role]}. Open this link to accept: ${res.data.url}`,
    });
    form.reset({ contact: "", role: v.role });
    router.refresh();
  });

  return (
    <div className="grid gap-4">
      <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-[1fr_14rem_auto] sm:items-start" noValidate>
        <Field id="contact" label="Mobile number or email" error={errors.contact?.message}>
          <Input placeholder="98765 43210 or name@example.com" autoComplete="off" {...form.register("contact", { required: "Enter a mobile number or email" })} />
        </Field>
        <Field id="role" label="Role" hint={ROLE_HELP[role]}>
          <NativeSelect {...form.register("role")}>
            {assignableRoles.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Button type="submit" disabled={isSubmitting} className="sm:mt-6">
          {isSubmitting ? "Creating…" : "Create invitation"}
        </Button>
      </form>
      {serverError && <Alert variant="destructive">{serverError}</Alert>}
      {result && <InviteLinkPanel url={result.url} message={result.message} phoneE164={result.phone} emailed={result.emailed} />}
    </div>
  );
}
