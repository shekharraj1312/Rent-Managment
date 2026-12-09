import "server-only";
import { sql } from "drizzle-orm";
import type { DbOrTx } from "@/server/db";
import { DomainError } from "@/server/actions";
import { logger } from "@/server/logger";

/**
 * App-level limits (ADR-046), on top of Better Auth's per-IP limits on the
 * auth endpoints and the per-number OTP throttle. Keyed by internal ids.
 */
export const RATE_LIMITS = {
  /** Portal claim attempts per signed-in user. */
  portalClaim: { limit: 10, windowSeconds: 60 * 60 },
  /** Renter maintenance requests and replies per user. */
  renterTicket: { limit: 10, windowSeconds: 60 * 60 },
  renterComment: { limit: 30, windowSeconds: 60 * 60 },
  /** Portal and team invitation links per organization. */
  invitation: { limit: 50, windowSeconds: 60 * 60 },
  /** Manual rent reminders per organization (each is also once per invoice per day). */
  manualReminder: { limit: 100, windowSeconds: 60 * 60 },
  /** CSV exports per user. */
  csvExport: { limit: 30, windowSeconds: 10 * 60 },
} as const;

export type RateLimitName = keyof typeof RATE_LIMITS;

export class RateLimitedError extends DomainError {
  constructor(readonly retryAfterSeconds: number) {
    const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
    super(`Too many attempts. Please try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`, "RATE_LIMITED");
  }
}

/** Counts one attempt for `name:id` and throws RateLimitedError past the limit. */
export async function enforceRateLimit(dbx: DbOrTx, name: RateLimitName, id: string, now: Date = new Date()): Promise<void> {
  const { limit, windowSeconds } = RATE_LIMITS[name];
  const windowMs = windowSeconds * 1000;
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  const res = await dbx.execute<{ count: number }>(sql`
    insert into action_rate_limits (key, window_start, count) values (${`${name}:${id}`}, ${windowStart.toISOString()}, 1)
    on conflict (key, window_start) do update set count = action_rate_limits.count + 1
    returning count`);
  const count = Number(res.rows[0]!.count);
  if (count > limit) {
    if (count === limit + 1) logger.warn("rate_limited", { limit: name });
    throw new RateLimitedError(Math.ceil((windowStart.getTime() + windowMs - now.getTime()) / 1000));
  }
}

/** Drops windows older than a day (daily job). */
export async function pruneRateLimits(dbx: DbOrTx): Promise<number> {
  const res = await dbx.execute(sql`delete from action_rate_limits where window_start < now() - interval '1 day'`);
  return res.rowCount ?? 0;
}
