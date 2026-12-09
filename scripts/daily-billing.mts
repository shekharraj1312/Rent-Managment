/**
 * The daily billing run without Inngest (local development, or a plain cron):
 * starts tenancies whose day has come, then creates every due invoice.
 * Idempotent, so it is safe to run repeatedly.
 *   pnpm jobs:daily
 */
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const { runDailyBilling } = await import("../src/features/invoices/service");
const { db, closeDb } = await import("../src/server/db/index");
try {
  const r = await runDailyBilling(db);
  console.log(`${r.today}: tenancies started ${r.promoted.started}, checked ${r.tenancies}, invoices created ${r.invoices}, failed ${r.failed}`);
  if (r.failed > 0) process.exitCode = 1;
} finally {
  await closeDb();
}
