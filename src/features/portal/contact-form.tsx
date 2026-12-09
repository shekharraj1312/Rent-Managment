"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import { useAction } from "@/components/forms/action-panel";
import { updateMyContactAction } from "./actions";

const PREFERENCES = [
  ["whatsapp", "WhatsApp"],
  ["sms", "SMS"],
  ["email", "Email"],
  ["none", "Don't send me reminders by email"],
] as const;

export function ContactForm({ initial }: { initial: { email: string; communicationPreference: string } }) {
  const a = useAction();
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setSaved(false);
        const f = new FormData(e.currentTarget);
        a.run(() => updateMyContactAction({ email: f.get("email"), communicationPreference: f.get("communicationPreference") }), () => setSaved(true));
      }}
    >
      {a.error && <Alert variant="destructive">{a.error}</Alert>}
      {saved && (
        <Alert variant="success" role="status">
          Saved. Your landlord sees the new details.
        </Alert>
      )}
      <Field id="email" label="Email (optional)" hint="For receipts and rent reminders by email." error={a.fe("email")}>
        <Input name="email" type="email" inputMode="email" autoComplete="email" defaultValue={initial.email} />
      </Field>
      <Field id="communicationPreference" label="How should your landlord contact you?" error={a.fe("communicationPreference")}>
        <NativeSelect name="communicationPreference" defaultValue={initial.communicationPreference}>
          {PREFERENCES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Button type="submit" className="w-full sm:w-fit" disabled={a.pending}>
        {a.pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}
