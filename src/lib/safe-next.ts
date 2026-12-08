/**
 * Validates a post-sign-in redirect target. Only same-origin, absolute paths
 * are allowed ("/invite/abc"), never "//evil.com", "/\evil.com" or URLs with a
 * scheme, so the `next` parameter can't be used as an open redirect.
 */
export function safeNextPath(next: unknown, fallback = "/select-organization"): string {
  if (typeof next !== "string" || next.length === 0 || next.length > 512) return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\\]/.test(next)) return fallback;
  try {
    const url = new URL(next, "http://rentease.local");
    if (url.origin !== "http://rentease.local") return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}

export function withNext(path: string, next: string | null | undefined) {
  return next ? `${path}?next=${encodeURIComponent(next)}` : path;
}

/** Client-side: the sanitized `next` from the current URL, or null. */
export function currentNextParam(): string | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("next");
  return raw ? safeNextPath(raw, "") || null : null;
}
