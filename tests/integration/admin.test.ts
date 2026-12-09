import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { auditLogs, jobRuns, session, user } from "@/db/schema";
import { closeDb, db } from "@/server/db";
import { newId } from "@/lib/ids";
import { AccessDeniedError } from "@/server/permissions/errors";
import { resolveOrgContext } from "@/server/permissions/context";
import { DomainError } from "@/server/actions";
import type { PlatformAdminContext } from "@/server/auth/session";
import * as admin from "@/features/admin/service";
import { adminListQuerySchema } from "@/features/admin/validation";
import { listMyOrganizations } from "@/features/organizations/service";
import { runDailyBilling } from "@/features/invoices/service";
import { createProperty } from "@/features/properties/service";
import { createUnit } from "@/features/units/service";
import { createTenancy } from "@/features/tenancies/service";
import { recordJobRun } from "@/server/jobs/job-runs";
import { createTestOrganization, createTestUser, orgContext, propertyInput, tenancyInput, testPhone, unitInput } from "../support/factories";

vi.spyOn(console, "info").mockImplementation(() => {});
vi.spyOn(console, "error").mockImplementation(() => {});
const Q = adminListQuerySchema.parse({});
let pa: PlatformAdminContext, ownerId: string, orgId: string, phone: string;

beforeAll(async () => {
  const a = await createTestUser("Platform Admin");
  await db.update(user).set({ role: "admin" }).where(eq(user.id, a.id));
  pa = { userId: a.id };
  phone = testPhone();
  ownerId = (await createTestUser("Suspend Owner", { phoneNumber: phone })).id;
  orgId = await createTestOrganization(ownerId, `Suspend Org ${newId().slice(-6)}`);
});
afterAll(() => closeDb());

const addSession = (userId: string) =>
  db.insert(session).values({ id: newId(), userId, token: newId(), expiresAt: new Date(Date.now() + 86_400_000), updatedAt: new Date() });

describe("platform admin", () => {
  it("refuses to run without a platform admin", async () => {
    await expect(admin.getPlatformMetrics(db, null as never)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(admin.listUsersForAdmin(db, { userId: "" }, Q)).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("shows counts only, and masks contact details", async () => {
    const m = await admin.getPlatformMetrics(db, pa);
    expect(m.organizations).toBeGreaterThan(0);
    const users = await admin.listUsersForAdmin(db, pa, adminListQuerySchema.parse({ q: phone }));
    expect(users.total).toBe(1);
    const [u] = users.rows;
    expect(u).not.toHaveProperty("phone_number");
    expect(u!.mobile).toBe(`+91 ••••• •${phone.slice(-4)}`);
    expect(JSON.stringify(users)).not.toContain(phone);
    expect(u!.email).toMatch(/^u••••@example\.test$/);
    expect(u!.organizations).toBe(1);
    const orgs = await admin.listOrganizationsForAdmin(db, pa, adminListQuerySchema.parse({ q: "Suspend Org" }));
    expect(orgs.rows.find((o) => o.id === orgId)).toMatchObject({ members: 1, properties: 0, suspended_at: null });
    expect(admin.maskEmail("sunita@example.com")).toBe("s••••@example.com");
  });

  it("suspends an organization: members locked out, no billing, audited; reactivates", async () => {
    const owner = await orgContext(ownerId, orgId);
    const { propertyId } = await createProperty(db, owner, propertyInput());
    const { unitId } = await createUnit(db, owner, propertyId, unitInput());
    await createTenancy(db, owner, tenancyInput(unitId, { activate: true, startDate: "2027-01-01" }), { today: "2026-12-20" });

    await admin.suspendOrganization(db, pa, { organizationId: orgId, reason: "Abuse report 12" });
    await expect(resolveOrgContext(db, { userId: ownerId, organizationId: orgId })).rejects.toMatchObject({ reason: "organization_suspended" });
    expect((await listMyOrganizations(db, ownerId)).find((o) => o.id === orgId)?.suspended).toBe(true);
    const billing = await runDailyBilling(db, { today: "2027-01-01", organizationId: orgId });
    expect(billing.tenancies).toBe(0);
    await expect(admin.suspendOrganization(db, pa, { organizationId: orgId, reason: "again" })).rejects.toBeInstanceOf(DomainError);

    const [audit] = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.organizationId, orgId), eq(auditLogs.action, "organization.suspended")));
    expect(audit).toMatchObject({ actorType: "platform_admin", actorUserId: pa.userId, metadata: { reason: "Abuse report 12" } });

    await admin.reactivateOrganization(db, pa, { organizationId: orgId, reason: "Resolved with owner" });
    await expect(resolveOrgContext(db, { userId: ownerId, organizationId: orgId })).resolves.toMatchObject({ role: "owner" });
    expect((await runDailyBilling(db, { today: "2027-01-01", organizationId: orgId })).tenancies).toBe(1);
    await expect(admin.reactivateOrganization(db, pa, { organizationId: orgId, reason: "again" })).rejects.toBeInstanceOf(DomainError);
    expect((await admin.listAdminAudit(db, pa)).map((r) => r.action)).toEqual(expect.arrayContaining(["organization.suspended", "organization.reactivated"]));
  });

  it("suspends a login: sessions end and the reason is audited; never self or another admin", async () => {
    const target = await createTestUser("Spammer");
    await addSession(target.id);
    await addSession(target.id);
    await admin.suspendUser(db, pa, { userId: target.id, reason: "Sending spam invitations" });
    const [row] = await db.select().from(user).where(eq(user.id, target.id));
    expect(row).toMatchObject({ banned: true, banReason: "Sending spam invitations" });
    expect(await db.select().from(session).where(eq(session.userId, target.id))).toHaveLength(0);
    const [audit] = await db.select().from(auditLogs).where(and(eq(auditLogs.entityId, target.id), eq(auditLogs.action, "user.suspended")));
    expect(audit).toMatchObject({ organizationId: null, actorType: "platform_admin", metadata: { sessionsEnded: 2 } });

    await expect(admin.suspendUser(db, pa, { userId: pa.userId, reason: "self harm" })).rejects.toBeInstanceOf(DomainError);
    const other = await createTestUser("Other admin");
    await db.update(user).set({ role: "admin" }).where(eq(user.id, other.id));
    await expect(admin.suspendUser(db, pa, { userId: other.id, reason: "rogue admin" })).rejects.toBeInstanceOf(DomainError);

    await admin.reactivateUser(db, pa, { userId: target.id, reason: "Appeal accepted" });
    const [after] = await db.select().from(user).where(eq(user.id, target.id));
    expect(after).toMatchObject({ banned: false, banReason: null });
  });

  it("records job runs, including failures", async () => {
    const job = `test-job-${newId().slice(-6)}`;
    await recordJobRun(db, job, async () => ({ invoices: 3, failed: 0 }));
    await recordJobRun(db, job, async () => ({ invoices: 1, failed: 2 }));
    await expect(recordJobRun(db, job, async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    const runs = await db.select().from(jobRuns).where(eq(jobRuns.job, job));
    expect(runs.map((r) => r.status).sort()).toEqual(["failed", "failed", "succeeded"]);
    expect(runs.find((r) => r.error)?.error).toBe("boom");
    expect(runs.every((r) => r.finishedAt)).toBe(true);
    const health = await admin.getSystemHealth(db, pa);
    expect(health.runs.some((r) => r.job === job)).toBe(true);
  });
});
