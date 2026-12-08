import "server-only";
import { createHmac } from "node:crypto";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { otpSendAttempts } from "@/db/schema";
import type { DbOrTx } from "@/server/db";

export const OTP_LIMITS = {
  /** Minimum gap between two sends to the same number. */
  cooldownSeconds: 30,
  /** Maximum sends to one number per rolling hour. */
  maxPerHour: 5,
} as const;

export function hashPhone(phoneE164: string, secret: string): string {
  return createHmac("sha256", secret).update(phoneE164).digest("hex");
}

export type ThrottleResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/**
 * Checks and records one OTP send for a number. Call BEFORE sending.
 * `now` is injectable for tests.
 */
export async function checkAndRecordOtpSend(
  dbx: DbOrTx,
  args: { phoneE164: string; secret: string; now?: Date },
): Promise<ThrottleResult> {
  const now = args.now ?? new Date();
  const phoneHash = hashPhone(args.phoneE164, args.secret);
  const hourAgo = new Date(now.getTime() - 3600_000);

  const recent = await dbx
    .select({ createdAt: otpSendAttempts.createdAt })
    .from(otpSendAttempts)
    .where(and(eq(otpSendAttempts.phoneHash, phoneHash), gte(otpSendAttempts.createdAt, hourAgo)))
    .orderBy(sql`${otpSendAttempts.createdAt} desc`);

  const last = recent[0]?.createdAt;
  if (last) {
    const since = (now.getTime() - last.getTime()) / 1000;
    if (since < OTP_LIMITS.cooldownSeconds) {
      return { allowed: false, retryAfterSeconds: Math.ceil(OTP_LIMITS.cooldownSeconds - since) };
    }
  }
  if (recent.length >= OTP_LIMITS.maxPerHour) {
    const oldest = recent[recent.length - 1]!.createdAt;
    return { allowed: false, retryAfterSeconds: Math.ceil((oldest.getTime() + 3600_000 - now.getTime()) / 1000) };
  }

  await dbx.insert(otpSendAttempts).values({ phoneHash, createdAt: now });
  // Opportunistic cleanup of rows older than a day.
  await dbx.delete(otpSendAttempts).where(lt(otpSendAttempts.createdAt, new Date(now.getTime() - 86_400_000)));
  return { allowed: true };
}
