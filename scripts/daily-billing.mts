/**
 * The daily billing run without Inngest (local development, or a plain cron):
 * starts tenancies whose day has come, creates every due invoice, then sends
 * the day's rent reminders.
 * Idempotent, so it is safe to run repeatedly.
 *   pnpm jobs:daily
 */
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const { runDailyBilling } = await import("../src/features/invoices/service");
const { runReminders } = await import("../src/features/notifications/service");
const { db, closeDb } = await import("../src/server/db/index");
const { recordJobRun } = await import("../src/server/jobs/job-runs");
const { pruneRateLimits } = await import("../src/server/rate-limit");
try {
  const r = await recordJobRun(db, "daily-billing", async () => {
    const x = await runDailyBilling(db);
    const rateLimitRowsPruned = await pruneRateLimits(db);
    return { today: x.today, tenancies: x.tenancies, invoices: x.invoices, failed: x.failed, started: x.promoted.started, rateLimitRowsPruned };
  });
  console.log(`${r.today}: tenancies started ${r.started}, checked ${r.tenancies}, invoices created ${r.invoices}, failed ${r.failed}`);
  const rem = await recordJobRun(db, "rent-reminders", async () => {
    const x = await runReminders(db, { today: r.today });
    return { queued: x.queued, emailsSent: x.sent, failed: x.failed };
  });
  console.log(`reminders queued ${rem.queued}, emails sent ${rem.emailsSent}, failed ${rem.failed}`);
  if (r.failed > 0) process.exitCode = 1;
} finally {
  await closeDb();
}
