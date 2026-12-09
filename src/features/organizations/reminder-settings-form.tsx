"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import { useAction } from "@/components/forms/action-panel";
import { updateReminderSettingsAction } from "./actions";
import { REMINDER_DAY_OPTIONS } from "./validation";

const dayLabel = (d: number) => (d === 0 ? "On the due date" : d === 1 ? "1 day before" : `${d} days before`);

export function ReminderSettingsForm({
  initial,
}: {
  initial: { remindersEnabled: boolean; reminderDaysBefore: number[]; overdueReminderEveryDays: number; overdueReminderMax: number };
}) {
  const a = useAction();
  const [saved, setSaved] = useState(false);
  const [enabled, setEnabled] = useState(initial.remindersEnabled);
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setSaved(false);
        const f = new FormData(e.currentTarget);
        a.run(
          () =>
            updateReminderSettingsAction({
              remindersEnabled: enabled,
              reminderDaysBefore: f.getAll("reminderDaysBefore"),
              overdueReminderEveryDays: f.get("overdueReminderEveryDays"),
              overdueReminderMax: f.get("overdueReminderMax"),
            }),
          () => setSaved(true),
        );
      }}
    >
      {a.error && <Alert variant="destructive">{a.error}</Alert>}
      {saved && (
        <Alert variant="success" role="status">
          Reminder settings saved.
        </Alert>
      )}
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" className="size-4" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        Send automatic rent reminders to renters
      </label>
      <fieldset className="grid gap-2" disabled={!enabled}>
        <legend className="mb-1 text-sm font-medium">Before rent is due</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {REMINDER_DAY_OPTIONS.map((d) => (
            <label key={d} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="reminderDaysBefore" value={d} defaultChecked={initial.reminderDaysBefore.includes(d)} className="size-4" />
              {dayLabel(d)}
            </label>
          ))}
        </div>
        {a.fe("reminderDaysBefore") && <p className="text-destructive text-sm">{a.fe("reminderDaysBefore")}</p>}
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2" disabled={!enabled}>
        <Field id="overdueReminderEveryDays" label="When overdue, remind every (days)" error={a.fe("overdueReminderEveryDays")}>
          <Input name="overdueReminderEveryDays" type="number" inputMode="numeric" min={1} max={30} defaultValue={initial.overdueReminderEveryDays} />
        </Field>
        <Field id="overdueReminderMax" label="Overdue reminders at most" hint="0 turns overdue reminders off." error={a.fe("overdueReminderMax")}>
          <Input name="overdueReminderMax" type="number" inputMode="numeric" min={0} max={10} defaultValue={initial.overdueReminderMax} />
        </Field>
      </fieldset>
      <p className="text-muted-foreground text-sm">Reminders go to renters in the portal and by email (if they gave one). For WhatsApp, use “Share on WhatsApp” on an invoice.</p>
      <Button type="submit" className="w-fit" disabled={a.pending}>
        {a.pending ? "Saving…" : "Save reminder settings"}
      </Button>
    </form>
  );
}
