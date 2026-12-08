import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, db } from "@/server/db";
import { auditLogs, propertyUnits } from "@/db/schema";
import { DomainError } from "@/server/actions";
import { AccessDeniedError } from "@/server/permissions/errors";
import type { OrgContext } from "@/server/permissions/context";
import {
  createProperty,
  getAccessibleProperty,
  getPortfolioSummary,
  listProperties,
  setPropertyArchived,
  updateProperty,
} from "@/features/properties/service";
import { createUnit, getAccessibleUnit, listUnits, setUnitStatus, updateUnit } from "@/features/units/service";
import { listPropertiesQuerySchema } from "@/features/properties/validation";
import { listUnitsQuerySchema } from "@/features/units/validation";
import { addMember, createTestOrganization, createTestUser, orgContext, propertyInput, unitInput } from "../support/factories";

let owner: OrgContext;
let accountant: OrgContext;

beforeAll(async () => {
  const u = await createTestUser("Owner");
  const orgId = await createTestOrganization(u.id, "Props Org");
  owner = await orgContext(u.id, orgId);
  const a = await createTestUser("Accountant");
  await addMember(orgId, a.id, "accountant");
  accountant = await orgContext(a.id, orgId);
});

afterAll(async () => {
  await closeDb();
});

describe("properties", () => {
  it("creates a property with an optional whole-property unit and an audit entry", async () => {
    const { propertyId } = await createProperty(db, owner, propertyInput({ name: "Lalbagh House", type: "independent_house", createSingleUnit: true }));
    const p = await getAccessibleProperty(db, owner, propertyId);
    expect(p).toMatchObject({ name: "Lalbagh House", status: "active", organizationId: owner.organizationId });
    const units = await listUnits(db, owner, listUnitsQuerySchema.parse({ propertyId }));
    expect(units.rows.map((r) => r.name)).toEqual(["Whole property"]);
    const audit = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.organizationId, owner.organizationId), eq(auditLogs.entityId, propertyId)));
    expect(audit.map((a) => a.action)).toContain("property.created");
  });

  it("rejects a duplicate name in the same organization (case-insensitive)", async () => {
    await createProperty(db, owner, propertyInput({ name: "Shanti Bhawan" }));
    await expect(createProperty(db, owner, propertyInput({ name: "shanti bhawan" }))).rejects.toBeInstanceOf(DomainError);
  });

  it("accountants can read but not create properties", async () => {
    await expect(createProperty(db, accountant, propertyInput())).rejects.toBeInstanceOf(AccessDeniedError);
    const list = await listProperties(db, accountant, listPropertiesQuerySchema.parse({}));
    expect(list.total).toBeGreaterThan(0);
  });

  it("updates a property and searches by name", async () => {
    const { propertyId } = await createProperty(db, owner, propertyInput({ name: "Old Name" }));
    await updateProperty(db, owner, propertyId, propertyInput({ name: "Kamla Niwas", locality: "Benta" }));
    const list = await listProperties(db, owner, listPropertiesQuerySchema.parse({ q: "kamla" }));
    expect(list.rows.map((r) => r.id)).toEqual([propertyId]);
  });

  it("blocks archiving while a unit is occupied, and editing while archived", async () => {
    const { propertyId } = await createProperty(db, owner, propertyInput());
    const { unitId } = await createUnit(db, owner, propertyId, unitInput());
    // Occupancy is only set by tenancies (Milestone 3); simulate it directly.
    await db.update(propertyUnits).set({ status: "occupied" }).where(eq(propertyUnits.id, unitId));
    await expect(setPropertyArchived(db, owner, propertyId, true)).rejects.toThrow(/occupied/);

    await db.update(propertyUnits).set({ status: "vacant" }).where(eq(propertyUnits.id, unitId));
    await setPropertyArchived(db, owner, propertyId, true);
    await expect(updateProperty(db, owner, propertyId, propertyInput())).rejects.toBeInstanceOf(DomainError);
    await expect(createUnit(db, owner, propertyId, unitInput())).rejects.toBeInstanceOf(DomainError);
    const archived = await listProperties(db, owner, listPropertiesQuerySchema.parse({ status: "archived" }));
    expect(archived.rows.map((r) => r.id)).toContain(propertyId);

    await setPropertyArchived(db, owner, propertyId, false);
    expect((await getAccessibleProperty(db, owner, propertyId)).archivedAt).toBeNull();
  });
});

describe("units", () => {
  it("stores money as paise and rejects duplicate unit names within a property", async () => {
    const { propertyId } = await createProperty(db, owner, propertyInput());
    const { unitId } = await createUnit(db, owner, propertyId, unitInput({ name: "101", expectedRent: "7,500.50", area: "350", areaUnit: "sq_ft" }));
    const { unit } = await getAccessibleUnit(db, owner, unitId);
    expect(unit.expectedRentPaise).toBe(750050n);
    expect(unit.areaUnit).toBe("sq_ft");
    await expect(createUnit(db, owner, propertyId, unitInput({ name: "101" }))).rejects.toBeInstanceOf(DomainError);
    await updateUnit(db, owner, unitId, unitInput({ name: "101", expectedRent: "8000" }));
    expect((await getAccessibleUnit(db, owner, unitId)).unit.expectedRentPaise).toBe(800000n);
  });

  it("manual status changes cannot touch occupied units", async () => {
    const { propertyId } = await createProperty(db, owner, propertyInput());
    const { unitId } = await createUnit(db, owner, propertyId, unitInput());
    await setUnitStatus(db, owner, unitId, "maintenance");
    expect((await getAccessibleUnit(db, owner, unitId)).unit.status).toBe("maintenance");
    await db.update(propertyUnits).set({ status: "occupied" }).where(eq(propertyUnits.id, unitId));
    await expect(setUnitStatus(db, owner, unitId, "vacant")).rejects.toBeInstanceOf(DomainError);
  });

  it("portfolio summary counts this organization only", async () => {
    const s = await getPortfolioSummary(db, owner);
    expect(s.properties).toBeGreaterThan(0);
    expect(s.units).toBeGreaterThanOrEqual(s.occupied + s.vacant);
    const other = await createTestUser();
    const otherOrg = await createTestOrganization(other.id, "Empty Org");
    expect(await getPortfolioSummary(db, await orgContext(other.id, otherOrg))).toMatchObject({ properties: 0, units: 0 });
  });
});
