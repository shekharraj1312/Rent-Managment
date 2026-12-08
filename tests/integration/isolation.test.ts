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

/* ------------------------------------------------------------------ */
/* Milestone 2: properties, units, assignments, invitations            */
/* ------------------------------------------------------------------ */
describe("property and unit isolation", () => {
  it("another organization's property or unit is indistinguishable from a missing one", async () => {
    const { createProperty, getAccessibleProperty, updateProperty, setPropertyArchived } = await import("@/features/properties/service");
    const { createUnit, getAccessibleUnit, setUnitStatus } = await import("@/features/units/service");
    const { orgContext, propertyInput, unitInput } = await import("../support/factories");
    const a = await orgContext(ownerA, orgA);
    const b = await orgContext(ownerB, orgB);
    const { propertyId } = await createProperty(db, a, propertyInput());
    const { unitId } = await createUnit(db, a, propertyId, unitInput());

    await expect(getAccessibleProperty(db, b, propertyId)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(updateProperty(db, b, propertyId, propertyInput())).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(setPropertyArchived(db, b, propertyId, true)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(createUnit(db, b, propertyId, unitInput())).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(getAccessibleUnit(db, b, unitId)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(setUnitStatus(db, b, unitId, "maintenance")).rejects.toBeInstanceOf(AccessDeniedError);

    const foreign = await getAccessibleProperty(db, b, propertyId).catch((e: Error) => e.message);
    const missing = await getAccessibleProperty(db, b, newId()).catch((e: Error) => e.message);
    expect(foreign).toBe(missing);
  });

  it("lists never include another organization's rows", async () => {
    const { createProperty, listProperties } = await import("@/features/properties/service");
    const { listUnits } = await import("@/features/units/service");
    const { listPropertiesQuerySchema } = await import("@/features/properties/validation");
    const { listUnitsQuerySchema } = await import("@/features/units/validation");
    const { orgContext, propertyInput } = await import("../support/factories");
    const a = await orgContext(ownerA, orgA);
    const b = await orgContext(ownerB, orgB);
    const { propertyId } = await createProperty(db, a, propertyInput({ name: "Only In A", createSingleUnit: true }));
    const bProps = await listProperties(db, b, listPropertiesQuerySchema.parse({ q: "Only In A" }));
    expect(bProps.total).toBe(0);
    // Filtering by a foreign propertyId returns nothing rather than leaking units.
    const bUnits = await listUnits(db, b, listUnitsQuerySchema.parse({ propertyId }));
    expect(bUnits.total).toBe(0);
  });

  it("cannot assign another organization's member to a property", async () => {
    const { createProperty, setPropertyAssignments } = await import("@/features/properties/service");
    const { orgContext, propertyInput } = await import("../support/factories");
    const pm = (await createTestUser("PM in B")).id;
    const pmMemberInB = await addMember(orgB, pm, "property_manager");
    const a = await orgContext(ownerA, orgA);
    const { propertyId } = await createProperty(db, a, propertyInput());
    await expect(setPropertyAssignments(db, a, propertyId, [pmMemberInB])).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("team management cannot reach another organization's members or invitations", async () => {
    const { changeMemberRole, removeMember, createInvitation, revokeInvitation, regenerateInvitationLink } = await import("@/features/team/service");
    const { createInvitationSchema } = await import("@/features/team/validation");
    const { orgContext, testPhone } = await import("../support/factories");
    const a = await orgContext(ownerA, orgA);
    const b = await orgContext(ownerB, orgB);
    const u = (await createTestUser("Member in B")).id;
    const memberInB = await addMember(orgB, u, "accountant");
    await expect(changeMemberRole(db, a, memberInB, "admin")).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(removeMember(db, a, memberInB)).rejects.toBeInstanceOf(AccessDeniedError);

    const { invitationId } = await createInvitation(db, b, createInvitationSchema.parse({ contact: testPhone(), role: "accountant" }));
    await expect(revokeInvitation(db, a, invitationId)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(regenerateInvitationLink(db, a, invitationId)).rejects.toBeInstanceOf(AccessDeniedError);
  });
});

describe("property manager scoping", () => {
  it("sees and edits only assigned properties and their units", async () => {
    const { createProperty, getAccessibleProperty, listProperties, setPropertyAssignments, updateProperty, getPortfolioSummary } =
      await import("@/features/properties/service");
    const { createUnit, getAccessibleUnit, listUnits } = await import("@/features/units/service");
    const { listPropertiesQuerySchema } = await import("@/features/properties/validation");
    const { listUnitsQuerySchema } = await import("@/features/units/validation");
    const { orgContext, propertyInput, unitInput } = await import("../support/factories");

    const owner = await orgContext(ownerA, orgA);
    const pmUser = (await createTestUser("Scoped PM")).id;
    const pmMember = await addMember(orgA, pmUser, "property_manager");
    const pm = await orgContext(pmUser, orgA);

    const assigned = await createProperty(db, owner, propertyInput({ name: "Assigned One" }));
    const other = await createProperty(db, owner, propertyInput({ name: "Not Assigned" }));
    const assignedUnit = await createUnit(db, owner, assigned.propertyId, unitInput());
    const otherUnit = await createUnit(db, owner, other.propertyId, unitInput());

    // Before assignment: nothing.
    expect((await listProperties(db, pm, listPropertiesQuerySchema.parse({}))).total).toBe(0);
    expect((await getPortfolioSummary(db, pm)).properties).toBe(0);

    await setPropertyAssignments(db, owner, assigned.propertyId, [pmMember]);

    const list = await listProperties(db, pm, listPropertiesQuerySchema.parse({}));
    expect(list.rows.map((r) => r.id)).toEqual([assigned.propertyId]);
    const units = await listUnits(db, pm, listUnitsQuerySchema.parse({}));
    expect(units.rows.map((r) => r.id)).toEqual([assignedUnit.unitId]);

    await expect(getAccessibleProperty(db, pm, other.propertyId)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(getAccessibleUnit(db, pm, otherUnit.unitId)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(createUnit(db, pm, other.propertyId, unitInput())).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(updateProperty(db, pm, other.propertyId, propertyInput())).rejects.toBeInstanceOf(AccessDeniedError);

    // Allowed on the assigned one; cannot create new properties or change assignments.
    await createUnit(db, pm, assigned.propertyId, unitInput());
    await expect(createProperty(db, pm, propertyInput())).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(setPropertyAssignments(db, pm, other.propertyId, [pmMember])).rejects.toBeInstanceOf(AccessDeniedError);
  });
});
