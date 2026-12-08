import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { otpSendAttempts } from "@/db/schema";
import { closeDb, db } from "@/server/db";
import { checkAndRecordOtpSend, hashPhone, OTP_LIMITS } from "@/server/auth/otp-throttle";

const secret = "test-secret-test-secret-test-secret";
let n = 0;
const phone = () => `+9198765${String(10000 + ++n).slice(-5)}`;

afterAll(async () => {
  await closeDb();
});

describe("per-number OTP throttle", () => {
  it("allows the first send and blocks a second within the cooldown", async () => {
    const p = phone();
    const t0 = new Date("2026-12-08T10:00:00Z");
    expect(await checkAndRecordOtpSend(db, { phoneE164: p, secret, now: t0 })).toEqual({ allowed: true });
    const blocked = await checkAndRecordOtpSend(db, { phoneE164: p, secret, now: new Date(t0.getTime() + 10_000) });
    expect(blocked).toEqual({ allowed: false, retryAfterSeconds: 20 });
    expect(await checkAndRecordOtpSend(db, { phoneE164: p, secret, now: new Date(t0.getTime() + 31_000) })).toEqual({ allowed: true });
  });

  it("caps sends per number per hour, then frees up after the hour", async () => {
    const p = phone();
    const t0 = new Date("2026-12-08T11:00:00Z");
    for (let i = 0; i < OTP_LIMITS.maxPerHour; i++) {
      const r = await checkAndRecordOtpSend(db, { phoneE164: p, secret, now: new Date(t0.getTime() + i * 60_000) });
      expect(r.allowed).toBe(true);
    }
    const blocked = await checkAndRecordOtpSend(db, { phoneE164: p, secret, now: new Date(t0.getTime() + 10 * 60_000) });
    expect(blocked.allowed).toBe(false);
    const later = await checkAndRecordOtpSend(db, { phoneE164: p, secret, now: new Date(t0.getTime() + 61 * 60_000) });
    expect(later.allowed).toBe(true);
  });

  it("limits are independent per number and numbers are stored hashed", async () => {
    const a = phone();
    const b = phone();
    const t0 = new Date("2026-12-08T12:00:00Z");
    expect((await checkAndRecordOtpSend(db, { phoneE164: a, secret, now: t0 })).allowed).toBe(true);
    expect((await checkAndRecordOtpSend(db, { phoneE164: b, secret, now: t0 })).allowed).toBe(true);
    const rows = await db.select().from(otpSendAttempts).where(eq(otpSendAttempts.phoneHash, hashPhone(a, secret)));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.phoneHash).not.toContain("98765");
  });
});
