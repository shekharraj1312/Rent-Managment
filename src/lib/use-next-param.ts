"use client";

import { useEffect, useState } from "react";
import { currentNextParam } from "./safe-next";

/**
 * The sanitized `?next=` value, read after hydration. Reading it from the URL
 * (instead of searchParams + Suspense) keeps the auth forms in the static
 * shell, so nothing the user typed is lost when dynamic data streams in.
 */
export function useNextParam(): string | null {
  const [next, setNext] = useState<string | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of browser-only data after hydration
  useEffect(() => setNext(currentNextParam()), []);
  return next;
}
