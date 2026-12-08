import "server-only";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { logger } from "@/server/logger";
import { AccessDeniedError, NoActiveOrganizationError, UnauthenticatedError } from "@/server/permissions/errors";

/** Known, user-safe domain error. Its message is shown to the user. */
export class DomainError extends Error {
  constructor(
    message: string,
    readonly code = "DOMAIN_ERROR",
  ) {
    super(message);
  }
}

/**
 * Field errors keyed by the LAST path segment, so nested payloads such as
 * { unit: { expectedRent } } still map onto the form field "expectedRent".
 */
export function toFieldErrors(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = [...issue.path].reverse().find((p) => typeof p === "string") as string | undefined;
    if (!key) continue;
    (out[key] ??= []).push(issue.message);
  }
  return out;
}

/**
 * Validates input with Zod and maps every failure to a safe ActionResult.
 * Unexpected errors are logged server-side and never leak stack traces or
 * database details to the browser (manifest §13.2 #14).
 */
export async function runAction<S extends z.ZodType, T>(
  schema: S,
  rawInput: unknown,
  handler: (input: z.infer<S>) => Promise<T>,
): Promise<ActionResult<T>> {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: "Please check the highlighted fields.",
      fieldErrors: toFieldErrors(parsed.error),
    };
  }
  try {
    return { ok: true, data: await handler(parsed.data) };
  } catch (err) {
    if (
      err instanceof DomainError ||
      err instanceof UnauthenticatedError ||
      err instanceof AccessDeniedError ||
      err instanceof NoActiveOrganizationError
    ) {
      return { ok: false, code: err.code, error: err.message };
    }
    // Next.js redirect()/notFound() must propagate.
    if (err && typeof err === "object" && "digest" in err) throw err;
    logger.error("action_failed", { message: err instanceof Error ? err.message : String(err) });
    return { ok: false, code: "INTERNAL_ERROR", error: "Something went wrong. Please try again." };
  }
}
