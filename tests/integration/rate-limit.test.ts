import { afterAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { closeDb, db } from "@/server/db";
import { newId } from "@/lib/ids";
import { enforceRateLimit, pruneRateLimits, RATE_LIMITS, RateLimitedError } from "@/server/rate-limit";

vi.spyOn(console, "warn").mockImplementation(() => {});
afterAll(() => closeDb());

describe("app rate limits", () => {
  it("allows up to the limit per window, then refuses with a retry time", async () => {
    const id = newId();
    const now = new Date("2027-03-01T10:05:00Z");
    const { limit } = RATE_LIMITS.csvExport;
    for (let i = 0; i < limit; i++) await enforceRateLimit(db, "csvExport", id, now);
    const err = await enforceRateLimit(db, "csvExport", id, now).catch((e) => e);
    expect(err).toBeInstanceOf(RateLimitedError);
    expect(err.code).toBe("RATE_LIMITED");
    expect(err.retryAfterSeconds).toBe(5 * 60); // 10-minute windows: 10:00–10:10
    expect(err.message).toBe("Too many attempts. Please try again in 5 minutes.");
    // Another id, another limit, and the next window, are unaffected.
    await enforceRateLimit(db, "csvExport", newId(), now);
    await enforceRateLimit(db, "renterTicket", id, now);
    await enforceRateLimit(db, "csvExport", id, new Date("2027-03-01T10:10:00Z"));
  });

  it("keys hold no personal data and old windows are pruned", async () => {
    const id = newId();
    await enforceRateLimit(db, "portalClaim", id, new Date(Date.now() - 3 * 86_400_000));
    const before = await db.execute<{ n: number }>(sql`select count(*)::int as n from action_rate_limits where key = ${`portalClaim:${id}`}`);
    expect(before.rows[0]!.n).toBe(1);
    expect(await pruneRateLimits(db)).toBeGreaterThan(0);
    const after = await db.execute<{ n: number }>(sql`select count(*)::int as n from action_rate_limits where key = ${`portalClaim:${id}`}`);
    expect(after.rows[0]!.n).toBe(0);
  });
});
