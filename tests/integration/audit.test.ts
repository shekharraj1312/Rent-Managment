import { afterAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { auditLogs } from "@/db/schema";
import { closeDb, db } from "@/server/db";
import { writeAudit } from "@/server/audit/audit";
import { createTestOrganization, createTestUser } from "../support/factories";

afterAll(async () => {
  await closeDb();
});

describe("audit log", () => {
  it("is append-only: UPDATE, DELETE and TRUNCATE are rejected by the database", async () => {
    const u = await createTestUser();
    const orgId = await createTestOrganization(u.id);
    await writeAudit(db, {
      organizationId: orgId,
      actor: { type: "user", userId: u.id },
      action: "test.event",
      entityType: "test",
      metadata: { a: 1 },
    });
    const [row] = await db.select().from(auditLogs).where(eq(auditLogs.action, "test.event"));
    expect(row).toBeDefined();

    await expect(db.update(auditLogs).set({ action: "tampered" }).where(eq(auditLogs.id, row!.id))).rejects.toThrow();
    await expect(db.delete(auditLogs).where(eq(auditLogs.id, row!.id))).rejects.toThrow();
    await expect(db.execute(sql`truncate table audit_logs`)).rejects.toThrow();

    const [still] = await db.select().from(auditLogs).where(eq(auditLogs.id, row!.id));
    expect(still?.action).toBe("test.event");
  });

  it("records system actors without a user", async () => {
    await writeAudit(db, { organizationId: null, actor: { type: "system" }, action: "system.ping", entityType: "system" });
    const [row] = await db.select().from(auditLogs).where(eq(auditLogs.action, "system.ping"));
    expect(row).toMatchObject({ actorType: "system", actorUserId: null });
  });
});
