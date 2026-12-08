"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Alert } from "@/components/ui/alert";
import { MANUAL_UNIT_STATUSES, UNIT_STATUS_LABELS, type UnitStatus } from "./constants";
import { setUnitStatusAction } from "./actions";

export function UnitStatusControl({ unitId, status }: { unitId: string; status: UnitStatus }) {
  const router = useRouter();
  const [value, setValue] = useState<string>(status === "occupied" ? "" : status);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (status === "occupied") {
    return <p className="text-muted-foreground text-sm">Occupied units change status automatically when the tenancy ends.</p>;
  }
  return (
    <div className="grid gap-2">
      {error && <Alert variant="destructive">{error}</Alert>}
      <div className="flex flex-wrap gap-2">
        <label htmlFor="unit-status" className="sr-only">
          Unit status
        </label>
        <NativeSelect id="unit-status" value={value} onChange={(e) => setValue(e.target.value)} className="w-56">
          {MANUAL_UNIT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {UNIT_STATUS_LABELS[s]}
            </option>
          ))}
        </NativeSelect>
        <Button
          variant="outline"
          disabled={pending || value === status}
          onClick={() => {
            if (value === "inactive" && !window.confirm("Mark this unit inactive? It will be hidden from vacancy counts.")) return;
            setError(null);
            start(async () => {
              const res = await setUnitStatusAction({ unitId, status: value });
              if (!res.ok) return setError(res.error);
              router.refresh();
            });
          }}
        >
          {pending ? "Saving…" : "Update status"}
        </Button>
      </div>
    </div>
  );
}
