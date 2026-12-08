"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import type { ActionResult } from "@/lib/action-result";
import { formatIndianMobile } from "@/lib/phone";
import { cn } from "@/lib/utils";
import {
  activateTenancyAction,
  addCoRenterAction,
  cancelTenancyAction,
  giveNoticeAction,
  removeCoRenterAction,
  renewTenancyAction,
  reviseRentAction,
  withdrawNoticeAction,
} from "./actions";

type Errors = Record<string, string[] | undefined>;

/** Runs an action, refreshes on success, and exposes the error and field errors. */
function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Errors>({});
  function run(fn: () => Promise<ActionResult<unknown>>, onDone?: () => void) {
    setError(null);
    setFieldErrors({});
    start(async () => {
      const res = await fn();
      if (!res.ok) {
        setFieldErrors(res.fieldErrors ?? {});
        return setError(res.error);
      }
      onDone?.();
      router.refresh();
    });
  }
  return { pending, error, fieldErrors, run, fe: (k: string) => fieldErrors[k]?.[0] };
}

function Panel({ title, open, onToggle, children, tone }: { title: string; open: boolean; onToggle: () => void; children: React.ReactNode; tone?: "danger" }) {
  return (
    <div className={cn("rounded-lg border", open && "bg-accent/30")}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className={cn("flex w-full items-center justify-between px-3 py-2.5 text-left text-sm font-medium", tone === "danger" && "text-destructive")}
      >
        {title}
        <span aria-hidden>{open ? "−" : "+"}</span>
      </button>
      {open && <div className="grid gap-3 border-t px-3 py-3">{children}</div>}
    </div>
  );
}

export function ActivateButton({ tenancyId, futureStart }: { tenancyId: string; futureStart: boolean }) {
  const a = useAction();
  return (
    <div className="grid gap-2">
      {a.error && <Alert variant="destructive">{a.error}</Alert>}
      <Button className="w-fit" disabled={a.pending} onClick={() => a.run(() => activateTenancyAction({ tenancyId }))}>
        {a.pending ? "Activating…" : futureStart ? "Activate (starts later)" : "Activate tenancy"}
      </Button>
    </div>
  );
}

export function TenancyActions({
  tenancyId,
  status,
  endDate,
  today,
  currentRent,
  escalationPercent,
  canMoveOut,
  canUpdate,
  canCancel,
}: {
  tenancyId: string;
  status: string;
  endDate: string | null;
  today: string;
  currentRent: string;
  escalationPercent: string | null;
  canMoveOut: boolean;
  canUpdate: boolean;
  canCancel: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (k: string) => setOpen(open === k ? null : k);
  const a = useAction();
  const done = () => setOpen(null);

  const suggested = escalationPercent ? String(Math.round(Number(currentRent) * (1 + Number(escalationPercent) / 100))) : "";
  const live = ["scheduled", "active", "notice_given"].includes(status);

  return (
    <div className="grid gap-2">
      {a.error && <Alert variant="destructive">{a.error}</Alert>}

      {canMoveOut && status === "active" && (
        <Panel title="Record notice" open={open === "notice"} onToggle={() => toggle("notice")}>
          <form
            className="grid gap-3 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              a.run(() => giveNoticeAction({ tenancyId, noticeGivenOn: f.get("noticeGivenOn"), moveOutDate: f.get("moveOutDate"), givenBy: f.get("givenBy") }), done);
            }}
          >
            <Field id="noticeGivenOn" label="Notice given on" error={a.fe("noticeGivenOn")}>
              <Input type="date" name="noticeGivenOn" defaultValue={today} max={today} />
            </Field>
            <Field id="moveOutDate" label="Move-out date" error={a.fe("moveOutDate")}>
              <Input type="date" name="moveOutDate" max={endDate ?? undefined} />
            </Field>
            <Field id="givenBy" label="Given by">
              <NativeSelect name="givenBy" defaultValue="renter">
                <option value="renter">Renter</option>
                <option value="landlord">Landlord</option>
              </NativeSelect>
            </Field>
            <Button type="submit" className="w-fit" disabled={a.pending}>
              Save notice
            </Button>
          </form>
        </Panel>
      )}

      {canMoveOut && status === "notice_given" && (
        <Button
          variant="outline"
          className="w-fit"
          disabled={a.pending}
          onClick={() => window.confirm("Withdraw the notice? The original end date comes back.") && a.run(() => withdrawNoticeAction({ tenancyId }))}
        >
          Withdraw notice
        </Button>
      )}

      {canUpdate && (status === "active" || status === "scheduled") && (
        <Panel title="Renew" open={open === "renew"} onToggle={() => toggle("renew")}>
          <form
            className="grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              a.run(
                () =>
                  renewTenancyAction({
                    tenancyId,
                    newEndDate: f.get("newEndDate"),
                    newRent: f.get("newRent"),
                    effectiveFrom: f.get("effectiveFrom"),
                    note: f.get("note"),
                  }),
                done,
              );
            }}
          >
            <Field id="newEndDate" label="New end date" hint="Leave empty to continue month-to-month." error={a.fe("newEndDate")}>
              <Input type="date" name="newEndDate" />
            </Field>
            <Field
              id="newRent"
              label="New monthly rent (₹, optional)"
              hint={escalationPercent ? `Agreed increase ${escalationPercent}% → ₹${Number(suggested).toLocaleString("en-IN")}` : "Leave empty to keep the current rent."}
              error={a.fe("newRent")}
            >
              <Input name="newRent" inputMode="decimal" defaultValue={suggested} />
            </Field>
            <Field id="effectiveFrom" label="New rent from (optional)" hint="Defaults to the day after the current end." error={a.fe("effectiveFrom")}>
              <Input type="date" name="effectiveFrom" />
            </Field>
            <Field id="renewNote" label="Note (optional)">
              <Input name="note" id="renewNote" />
            </Field>
            <Button type="submit" className="w-fit" disabled={a.pending}>
              Save renewal
            </Button>
          </form>
        </Panel>
      )}

      {canUpdate && live && (
        <Panel title="Change rent" open={open === "rent"} onToggle={() => toggle("rent")}>
          <form
            className="grid gap-3 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              a.run(() => reviseRentAction({ tenancyId, effectiveFrom: f.get("effectiveFrom"), rent: f.get("rent"), note: f.get("note") }), done);
            }}
          >
            <Field id="reviseFrom" label="New rent from" error={a.fe("effectiveFrom")}>
              <Input type="date" name="effectiveFrom" id="reviseFrom" />
            </Field>
            <Field id="reviseRent" label="New monthly rent (₹)" error={a.fe("rent")}>
              <Input name="rent" id="reviseRent" inputMode="decimal" />
            </Field>
            <Field id="reviseNote" label="Reason (optional)">
              <Input name="note" id="reviseNote" />
            </Field>
            <p className="text-muted-foreground text-sm sm:col-span-3">Earlier rent stays in the history. Past terms can&apos;t be changed.</p>
            <Button type="submit" className="w-fit" disabled={a.pending}>
              Save new rent
            </Button>
          </form>
        </Panel>
      )}

      {canCancel && (live || status === "draft" || status === "pending_approval") && (
        <Panel title={status === "draft" ? "Discard draft" : "Cancel tenancy"} tone="danger" open={open === "cancel"} onToggle={() => toggle("cancel")}>
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              a.run(() => cancelTenancyAction({ tenancyId, reason: f.get("reason") }), done);
            }}
          >
            <p className="text-muted-foreground text-sm">
              {status === "draft"
                ? "The draft is kept in history as cancelled."
                : "Use this only for a tenancy entered by mistake. The unit is released. Tenancies that really ended close through move-out (next milestone)."}
            </p>
            <Field id="reason" label="Reason" error={a.fe("reason")}>
              <Input name="reason" id="reason" />
            </Field>
            <Button type="submit" variant="destructive" className="w-fit" disabled={a.pending}>
              {status === "draft" ? "Discard draft" : "Cancel tenancy"}
            </Button>
          </form>
        </Panel>
      )}
    </div>
  );
}

type Person = { renterId: string; fullName: string; phoneNumber: string; isPrimary: boolean; status: string };

export function CoRenters({
  tenancyId,
  people,
  renterOptions,
  editable,
}: {
  tenancyId: string;
  people: Person[];
  renterOptions: { id: string; fullName: string; phoneNumber: string }[];
  editable: boolean;
}) {
  const a = useAction();
  const [adding, setAdding] = useState(false);
  const [mode, setMode] = useState<"new" | "existing">("new");
  const onTenancy = new Set(people.map((p) => p.renterId));
  return (
    <div className="grid gap-3">
      {a.error && <Alert variant="destructive">{a.error}</Alert>}
      <ul className="divide-y">
        {people.map((p) => (
          <li key={p.renterId} className="flex flex-wrap items-center gap-2 py-2">
            <span className="min-w-0 flex-1">
              <Link href={`/renters/${p.renterId}`} className="block font-medium hover:underline">
                {p.fullName}
              </Link>
              <span className="text-muted-foreground block text-sm">
                {formatIndianMobile(p.phoneNumber)} · {p.isPrimary ? "Main renter" : "Co-renter"}
                {p.status === "archived" && " · archived"}
              </span>
            </span>
            {editable && !p.isPrimary && (
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive"
                disabled={a.pending}
                onClick={() => window.confirm(`Remove ${p.fullName} from this tenancy?`) && a.run(() => removeCoRenterAction({ tenancyId, renterId: p.renterId }))}
              >
                Remove
              </Button>
            )}
          </li>
        ))}
      </ul>
      {editable &&
        (adding ? (
          <form
            className="grid gap-3 rounded-lg border p-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              a.run(
                () =>
                  addCoRenterAction({
                    tenancyId,
                    renterMode: mode,
                    renterId: f.get("renterId") ?? undefined,
                    newRenterName: f.get("newRenterName") ?? undefined,
                    newRenterPhone: f.get("newRenterPhone") ?? undefined,
                    newRenterEmail: f.get("newRenterEmail") ?? undefined,
                  }),
                () => setAdding(false),
              );
            }}
          >
            <NativeSelect aria-label="New or existing renter" value={mode} onChange={(e) => setMode(e.target.value as "new" | "existing")} className="sm:w-60">
              <option value="new">New renter</option>
              <option value="existing">Existing renter</option>
            </NativeSelect>
            {mode === "existing" ? (
              <Field id="coRenterId" label="Renter" error={a.fe("renterId")}>
                <NativeSelect name="renterId" id="coRenterId">
                  <option value="">Choose…</option>
                  {renterOptions
                    .filter((r) => !onTenancy.has(r.id))
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.fullName} · {formatIndianMobile(r.phoneNumber)}
                      </option>
                    ))}
                </NativeSelect>
              </Field>
            ) : (
              <div className="grid gap-3 sm:grid-cols-3">
                <Field id="coName" label="Full name" error={a.fe("newRenterName")}>
                  <Input name="newRenterName" id="coName" />
                </Field>
                <Field id="coPhone" label="Mobile number" error={a.fe("newRenterPhone")}>
                  <Input name="newRenterPhone" id="coPhone" inputMode="tel" />
                </Field>
                <Field id="coEmail" label="Email (optional)" error={a.fe("newRenterEmail")}>
                  <Input name="newRenterEmail" id="coEmail" type="email" />
                </Field>
              </div>
            )}
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={a.pending}>
                Add co-renter
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <Button size="sm" variant="outline" className="w-fit" onClick={() => setAdding(true)}>
            Add co-renter
          </Button>
        ))}
    </div>
  );
}
