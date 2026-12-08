/**
 * Daily tenancy job: upcoming tenancies whose start date has arrived become
 * active. Idempotent. Runs from Inngest from M4; until then via cron/manual:
 *   pnpm jobs:tenancies
 */
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const { advanceTenancyStatuses } = await import("../src/features/tenancies/service");
const { db, closeDb } = await import("../src/server/db/index");
try {
  const r = await advanceTenancyStatuses(db);
  console.log(`Tenancies started: ${r.started}`);
} finally {
  await closeDb();
}
