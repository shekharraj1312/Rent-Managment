"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import { useAction } from "@/components/forms/action-panel";
import { CATEGORY_LABELS, MAINTENANCE_CATEGORIES, MAINTENANCE_PRIORITIES, NEXT_STATUSES, PRIORITY_LABELS, STATUS_ACTION_LABELS, type MaintenancePriority, type MaintenanceStatus } from "./status";
import { addStaffCommentAction, commentOnMyTicketAction, createTicketAction, raiseTicketAction, updateTicketAction } from "./actions";

function CategorySelect({ error }: { error?: string }) {
  return (
    <Field id="category" label="What kind of problem?" error={error}>
      <NativeSelect name="category" defaultValue="other">
        {MAINTENANCE_CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {CATEGORY_LABELS[c]}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );
}

function TitleAndDetails({ fe }: { fe: (k: string) => string | undefined }) {
  return (
    <>
      <Field id="title" label="What needs fixing?" error={fe("title")}>
        <Input name="title" maxLength={120} placeholder="e.g. Kitchen tap is leaking" autoComplete="off" />
      </Field>
      <Field id="description" label="Details (optional)" hint="Where exactly, since when, and when someone can come in." error={fe("description")}>
        <Textarea name="description" rows={4} maxLength={2000} />
      </Field>
    </>
  );
}

/** Staff: new request for a unit. */
export function NewTicketForm({ units, defaultUnitId }: { units: { id: string; name: string; propertyName: string }[]; defaultUnitId?: string }) {
  const a = useAction();
  const router = useRouter();
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        a.run(async () => {
          const res = await createTicketAction(Object.fromEntries(f));
          if (res.ok) router.push(`/maintenance/${res.data.ticketId}`);
          return res;
        });
      }}
    >
      {a.error && <Alert variant="destructive">{a.error}</Alert>}
      <Field id="unitId" label="Unit" error={a.fe("unitId")}>
        <NativeSelect name="unitId" defaultValue={defaultUnitId ?? ""}>
          <option value="">Choose a unit</option>
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.propertyName} · {u.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <TitleAndDetails fe={a.fe} />
      <div className="grid gap-4 sm:grid-cols-2">
        <CategorySelect error={a.fe("category")} />
        <Field id="priority" label="Priority">
          <NativeSelect name="priority" defaultValue="normal">
            {MAINTENANCE_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <Button type="submit" className="w-fit" disabled={a.pending}>
        {a.pending ? "Saving…" : "Create request"}
      </Button>
    </form>
  );
}

/** Renter portal: raise a request for one of their homes. */
export function RaiseTicketForm({ homes }: { homes: { id: string; label: string }[] }) {
  const a = useAction();
  const router = useRouter();
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        a.run(async () => {
          const res = await raiseTicketAction(Object.fromEntries(f));
          if (res.ok) router.push(`/portal/maintenance/${res.data.ticketId}`);
          return res;
        });
      }}
    >
      {a.error && <Alert variant="destructive">{a.error}</Alert>}
      {homes.length > 1 ? (
        <Field id="tenancyId" label="Which home?" error={a.fe("tenancyId")}>
          <NativeSelect name="tenancyId" defaultValue="">
            <option value="">Choose</option>
            {homes.map((h) => (
              <option key={h.id} value={h.id}>
                {h.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : (
        <input type="hidden" name="tenancyId" value={homes[0]?.id ?? ""} />
      )}
      <TitleAndDetails fe={a.fe} />
      <CategorySelect error={a.fe("category")} />
      <Button type="submit" className="w-full sm:w-fit" disabled={a.pending}>
        {a.pending ? "Sending…" : "Send request"}
      </Button>
    </form>
  );
}

/** Staff: status buttons, priority, and a reply or internal note. */
export function TicketStaffActions({ ticketId, status, priority }: { ticketId: string; status: MaintenanceStatus; priority: MaintenancePriority }) {
  const a = useAction();
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  return (
    <div className="grid gap-4">
      {a.error && <Alert variant="destructive">{a.error}</Alert>}
      {done && (
        <Alert variant="success" role="status">
          {done}
        </Alert>
      )}
      <div className="grid gap-2">
        <Field id="reply" label={internal ? "Internal note (only your team sees this)" : "Message to the renter (optional)"} error={a.fe("body") ?? a.fe("note")}>
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={2000} placeholder={internal ? "e.g. Plumber quoted ₹800" : "e.g. Plumber will come tomorrow at 10"} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} className="size-4" />
          Internal note — don&apos;t show the renter
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={a.pending || !body.trim()}
          onClick={() => a.run(() => addStaffCommentAction({ ticketId, body, internal }), () => (setBody(""), setDone(internal ? "Note added." : "Message sent.")))}
        >
          {internal ? "Add note" : "Send message"}
        </Button>
        {!internal &&
          NEXT_STATUSES[status].map((s) => (
            <Button
              key={s}
              type="button"
              variant={s === "resolved" ? "default" : "outline"}
              disabled={a.pending}
              onClick={() => a.run(() => updateTicketAction({ ticketId, status: s, note: body || undefined }), () => (setBody(""), setDone("Status updated.")))}
            >
              {STATUS_ACTION_LABELS[s]}
            </Button>
          ))}
      </div>
      <Field id="priority" label="Priority">
        <NativeSelect
          defaultValue={priority}
          disabled={a.pending}
          className="sm:w-48"
          onChange={(e) => a.run(() => updateTicketAction({ ticketId, priority: e.target.value }), () => setDone("Priority updated."))}
        >
          {MAINTENANCE_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABELS[p]}
            </option>
          ))}
        </NativeSelect>
      </Field>
    </div>
  );
}

/** Renter portal: reply on their own request. */
export function RenterReplyForm({ ticketId }: { ticketId: string }) {
  const a = useAction();
  const [body, setBody] = useState("");
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        a.run(() => commentOnMyTicketAction({ ticketId, body }), () => setBody(""));
      }}
    >
      {a.error && <Alert variant="destructive">{a.error}</Alert>}
      <Field id="reply" label="Add a message" error={a.fe("body")}>
        <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={2000} />
      </Field>
      <Button type="submit" className="w-full sm:w-fit" disabled={a.pending || !body.trim()}>
        {a.pending ? "Sending…" : "Send"}
      </Button>
    </form>
  );
}
