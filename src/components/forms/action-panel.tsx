"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ActionResult } from "@/lib/action-result";
import { cn } from "@/lib/utils";

type Errors = Record<string, string[] | undefined>;

/** Runs an action, refreshes on success, and exposes the error and field errors. */
export function useAction() {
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

export function Panel({ title, open, onToggle, children, tone }: { title: string; open: boolean; onToggle: () => void; children: React.ReactNode; tone?: "danger" }) {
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

