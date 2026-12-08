const IST = "Asia/Kolkata";

/** "08 Dec 2026" in India time (manifest §10.1). */
export function formatDateIN(d: Date | string | number): string {
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: IST }).format(new Date(d));
}

/** "08 Dec 2026, 14:05" in India time. */
export function formatDateTimeIN(d: Date | string | number): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: IST,
  }).format(new Date(d));
}
