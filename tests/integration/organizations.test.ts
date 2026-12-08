import { afterAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { auditLogs, member, organization, organizationSettings, user } from "@/db/schema";
import { closeDb, db } from "@/server/db";
import { createOrganization, listMyOrganizations } from "@/features/organizations/service";
import { newId } from "@/lib/ids";
import { addMember, createTestOrganization, createTestUser } from "../support/factories";

afterAll(async () => {
  // Pool is process-global; let vitest exit cleanly.
  await closeDb();
});

describe("createOrganization", () => {
  it("creates organization, owner membership, settings and audit event atomically", async () => {
    const u = await createTestUser();
    const orgId = await createTestOrganization(u.id, "Mithila Rentals");

    const [org] = await db.select().from(organization).where(eq(organization.id, orgId));
    expect(org?.name).toBe("Mithila Rentals");

    const members = await db.select().from(member).where(eq(member.organizationId, orgId));
    expect(members).toHaveLength(1);
    expect(members[0]).toMatchObject({ userId: u.id, role: "owner", status: "active" });

    const [settings] = await db.select().from(organizationSettings).where(eq(organizationSettings.organizationId, orgId));
    expect(settings).toMatchObject({ city: "Darbhanga", state: "Bihar", timezone: "Asia/Kolkata", currency: "INR", isDemo: false });

    const audits = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.organizationId, orgId), eq(auditLogs.action, "organization.created")));
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actorUserId: u.id, actorType: "user", entityId: orgId });
  });

  it("rolls back everything when any step fails", async () => {
    const before = await db.select({ n: sql<number>`count(*)::int` }).from(organization);
    const missingUser = newId(); // FK on member.user_id will fail
    await expect(
      createOrganization(db, {
        userId: missingUser,
        input: { organizationName: "Ghost Org", ownerName: "Nobody", city: "Patna", state: "Bihar" },
      }),
    ).rejects.toThrow();
    const after = await db.select({ n: sql<number>`count(*)::int` }).from(organization);
    expect(after[0]!.n).toBe(before[0]!.n);
  });

  it("fills an empty user name (phone sign-up) but never overwrites an existing one", async () => {
    const blankId = newId();
    await db.insert(user).values({ id: blankId, name: "", email: `${blankId}@phone.rentease.invalid`, createdAt: new Date(), updatedAt: new Date() });
    await createOrganization(db, { userId: blankId, input: { organizationName: "A", ownerName: "Sita Devi", city: "Darbhanga", state: "Bihar" } });
    expect((await db.select().from(user).where(eq(user.id, blankId)))[0]?.name).toBe("Sita Devi");

    const named = await createTestUser("Existing Name");
    await createOrganization(db, { userId: named.id, input: { organizationName: "B", ownerName: "Other", city: "Darbhanga", state: "Bihar" } });
    expect((await db.select().from(user).where(eq(user.id, named.id)))[0]?.name).toBe("Existing Name");
  });
});

describe("listMyOrganizations", () => {
  it("lists only the user's ACTIVE memberships", async () => {
    const u = await createTestUser();
    const other = await createTestUser();
    const mine = await createTestOrganization(u.id, "Mine");
    const suspendedIn = await createTestOrganization(other.id, "Suspended In");
    const notMine = await createTestOrganization(other.id, "Not Mine");
    await addMember(suspendedIn, u.id, "admin", "suspended");

    const ids = (await listMyOrganizations(db, u.id)).map((o) => o.id);
    expect(ids).toEqual([mine]);
    expect(ids).not.toContain(notMine);
  });
});

describe("membership constraints", () => {
  it("rejects unknown membership status values", async () => {
    const u = await createTestUser();
    const orgId = await createTestOrganization(u.id);
    const v = await createTestUser();
    await expect(addMember(orgId, v.id, "admin", "bogus" as "active")).rejects.toThrow();
  });

  it("allows only one membership row per user per organization", async () => {
    const u = await createTestUser();
    const orgId = await createTestOrganization(u.id);
    await expect(addMember(orgId, u.id, "admin")).rejects.toThrow();
  });
});
