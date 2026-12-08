import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/server/db";
import { resolveOrgContext } from "@/server/permissions/context";
import { AccessDeniedError } from "@/server/permissions/errors";
import { newId } from "@/lib/ids";
import { addMember, createTestOrganization, createTestUser } from "../support/factories";

/**
 * Release-blocking isolation checks (manifest §13.2 #1) for the M1 surface:
 * organization context resolution. Every later milestone extends this file
 * with its resources.
 */
let ownerA: string, ownerB: string, orgA: string, orgB: string;

beforeAll(async () => {
  ownerA = (await createTestUser("Owner A")).id;
  ownerB = (await createTestUser("Owner B")).id;
  orgA = await createTestOrganization(ownerA, "Org A");
  orgB = await createTestOrganization(ownerB, "Org B");
});

afterAll(async () => {
  await closeDb();
});

describe("organization context isolation", () => {
  it("resolves the user's own organization", async () => {
    const ctx = await resolveOrgContext(db, { userId: ownerA, organizationId: orgA }, "settings:update");
    expect(ctx).toMatchObject({ organizationId: orgA, role: "owner", userId: ownerA });
  });

  it("denies another organization's ID (e.g. a forged activeOrganizationId)", async () => {
    await expect(resolveOrgContext(db, { userId: ownerA, organizationId: orgB })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(resolveOrgContext(db, { userId: ownerB, organizationId: orgA })).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("gives the same error for a non-existent organization (no existence leak)", async () => {
    const forged = resolveOrgContext(db, { userId: ownerA, organizationId: orgB }).catch((e) => e);
    const missing = resolveOrgContext(db, { userId: ownerA, organizationId: newId() }).catch((e) => e);
    const [a, b] = await Promise.all([forged, missing]);
    expect(a).toBeInstanceOf(AccessDeniedError);
    expect(b).toBeInstanceOf(AccessDeniedError);
    expect((a as Error).message).toBe((b as Error).message);
  });

  it.each(["invited", "suspended", "removed"] as const)("denies a %s member", async (status) => {
    const u = (await createTestUser()).id;
    await addMember(orgA, u, "admin", status);
    await expect(resolveOrgContext(db, { userId: u, organizationId: orgA })).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("denies a member with an unknown role", async () => {
    const u = (await createTestUser()).id;
    await addMember(orgA, u, "member");
    await expect(resolveOrgContext(db, { userId: u, organizationId: orgA })).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("enforces permissions per role", async () => {
    const acct = (await createTestUser()).id;
    await addMember(orgA, acct, "accountant");
    await expect(resolveOrgContext(db, { userId: acct, organizationId: orgA }, "payment:record")).resolves.toMatchObject({ role: "accountant" });
    await expect(resolveOrgContext(db, { userId: acct, organizationId: orgA }, "settings:update")).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(resolveOrgContext(db, { userId: acct, organizationId: orgA }, "renter:read_documents")).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("a member of both organizations gets separate, correct roles in each", async () => {
    const u = (await createTestUser()).id;
    await addMember(orgA, u, "property_manager");
    await addMember(orgB, u, "accountant");
    expect((await resolveOrgContext(db, { userId: u, organizationId: orgA })).role).toBe("property_manager");
    expect((await resolveOrgContext(db, { userId: u, organizationId: orgB })).role).toBe("accountant");
  });
});
