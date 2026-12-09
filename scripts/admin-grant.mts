/**
 * Grants or revokes platform admin rights (ADR-045). There is deliberately no
 * UI or HTTP endpoint for this: it needs database access.
 *   pnpm admin:grant +919876543210            grant
 *   pnpm admin:grant +919876543210 --revoke   revoke
 * The person must have signed in once so their account exists.
 */
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const { eq } = await import("drizzle-orm");
const { user } = await import("../src/db/schema/index");
const { db, closeDb } = await import("../src/server/db/index");
const { writeAudit } = await import("../src/server/audit/audit");
const { maskMobile, normalizeIndianMobile } = await import("../src/lib/phone");

const arg = process.argv.slice(2).find((a) => !a.startsWith("--"));
const revoke = process.argv.includes("--revoke");
const phone = arg ? normalizeIndianMobile(arg) : null;
if (!phone) {
  console.error("Usage: pnpm admin:grant <Indian mobile number> [--revoke]");
  process.exit(1);
}
try {
  await db.transaction(async (tx) => {
    const [u] = await tx
      .update(user)
      .set({ role: revoke ? "user" : "admin" })
      .where(eq(user.phoneNumber, phone))
      .returning({ id: user.id });
    if (!u) throw new Error(`No account with mobile ${maskMobile(phone)}. Ask them to sign in once first.`);
    await writeAudit(tx, {
      organizationId: null,
      actor: { type: "system" },
      action: revoke ? "platform_admin.revoked" : "platform_admin.granted",
      entityType: "user",
      entityId: u.id,
      metadata: { via: "cli" },
    });
  });
  console.log(`${revoke ? "Revoked" : "Granted"} platform admin for ${maskMobile(phone)}.`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await closeDb();
}
