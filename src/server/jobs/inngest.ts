import "server-only";
import { Inngest } from "inngest";
import { db } from "@/server/db";
import { logger } from "@/server/logger";
import { runDailyBilling } from "@/features/invoices/service";

/**
 * Durable background jobs (manifest §5.8: never Next.js process memory or
 * setTimeout). Keys come from INNGEST_EVENT_KEY / INNGEST_SIGNING_KEY; locally
 * run `npx inngest-cli dev` and set INNGEST_DEV=1, or call `pnpm jobs:daily`.
 */
export const inngest = new Inngest({ id: "rentease" });

/** Daily at 01:00 India time: start tenancies whose day has come, then create due invoices (APPROACH §7). */
export const dailyBilling = inngest.createFunction(
  { id: "daily-billing", triggers: [{ cron: "TZ=Asia/Kolkata 0 1 * * *" }], retries: 3, concurrency: { limit: 1 } },
  async ({ step }) => {
    // One step: the work is idempotent, so a retry after a partial run is safe.
    const result = await step.run("generate-invoices", async () => {
      const r = await runDailyBilling(db);
      return { today: r.today, tenancies: r.tenancies, invoices: r.invoices, failed: r.failed, started: r.promoted.started };
    });
    logger.info("daily_billing_done", result);
    if (result.failed > 0) throw new Error(`${result.failed} tenancies failed invoice generation`);
    return result;
  },
);

export const functions = [dailyBilling];
