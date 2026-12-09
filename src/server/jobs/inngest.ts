import "server-only";
import { Inngest } from "inngest";
import { db } from "@/server/db";
import { logger } from "@/server/logger";
import { runDailyBilling } from "@/features/invoices/service";
import { runReminders } from "@/features/notifications/service";
import { recordJobRun } from "./job-runs";
import { pruneRateLimits } from "@/server/rate-limit";

/**
 * Durable background jobs (manifest §5.8: never Next.js process memory or
 * setTimeout). Keys come from INNGEST_EVENT_KEY / INNGEST_SIGNING_KEY; locally
 * run `npx inngest-cli dev` and set INNGEST_DEV=1, or call `pnpm jobs:daily`.
 */
export const inngest = new Inngest({ id: "rentease" });

/** Daily at 01:00 India time: start tenancies whose day has come, create due invoices (APPROACH §7), then send rent reminders (§9). */
export const dailyBilling = inngest.createFunction(
  { id: "daily-billing", triggers: [{ cron: "TZ=Asia/Kolkata 0 1 * * *" }], retries: 3, concurrency: { limit: 1 } },
  async ({ step }) => {
    // One step: the work is idempotent, so a retry after a partial run is safe.
    const result = await step.run("generate-invoices", () =>
      recordJobRun(db, "daily-billing", async () => {
        const r = await runDailyBilling(db);
        const rateLimitRowsPruned = await pruneRateLimits(db);
        return { today: r.today, tenancies: r.tenancies, invoices: r.invoices, failed: r.failed, started: r.promoted.started, rateLimitRowsPruned };
      }),
    );
    logger.info("daily_billing_done", result);
    // Separate step: a reminder retry never re-runs billing. Idempotent per invoice, kind, channel and day.
    const reminders = await step.run("send-reminders", () =>
      recordJobRun(db, "rent-reminders", async () => {
        const r = await runReminders(db, { today: result.today });
        return { queued: r.queued, emailsSent: r.sent, failed: r.failed };
      }),
    );
    logger.info("daily_reminders_done", reminders);
    if (result.failed > 0) throw new Error(`${result.failed} tenancies failed invoice generation`);
    return { ...result, reminders };
  },
);

export const functions = [dailyBilling];
