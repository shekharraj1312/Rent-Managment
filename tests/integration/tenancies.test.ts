import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, db } from "@/server/db";
import { propertyUnits, tenancies, tenancyEvents, tenancyTermsHistory } from "@/db/schema";
import { DomainError } from "@/server/actions";
import { AccessDeniedError } from "@/server/permissions/errors";
import type { OrgContext } from "@/server/permissions/context";
import { createProperty, setPropertyArchived } from "@/features/properties/service";
import { createUnit, getAccessibleUnit, setUnitStatus } from "@/features/units/service";
import { createRenter, setRenterArchived } from "@/features/renters/service";
import {
  activateTenancy,
  addCoRenter,
  advanceTenancyStatuses,
  cancelTenancy,
  createTenancy,
  getTenancyDetail,
  giveNotice,
  listTenancies,
  listUnitTenancies,
  removeCoRenter,
  renewTenancy,
  reviseRent,
  updateDraft,
  withdrawNotice,
} from "@/features/tenancies/service";
import { listTenanciesQuerySchema, termsSchema } from "@/features/tenancies/validation";
import { addMember, createTestOrganization, createTestUser, orgContext, propertyInput, renterInput, tenancyInput, unitInput } from "../support/factories";

const TODAY = "2027-01-15";
let owner: OrgContext;
let accountant: OrgContext;

async function newUnit() {
  const { propertyId } = await createProperty(db, owner, propertyInput());
  const { unitId } = await createUnit(db, owner, propertyId, unitInput());
  return { propertyId, unitId };
}
const unitStatus = async (unitId: string) => (await getAccessibleUnit(db, owner, unitId)).unit.status;
const statusOf = async (tenancyId: string) => (await db.select({ s: tenancies.status }).from(tenancies).where(eq(tenancies.id, tenancyId)))[0]!.s;

beforeAll(async () => {
  const u = await createTestUser("Owner");
  const orgId = await createTestOrganization(u.id, "Tenancy Org");
  owner = await orgContext(u.id, orgId);
  const a = await createTestUser("Accountant");
  await addMember(orgId, a.id, "accountant");
  accountant = await orgContext(a.id, orgId);
});

afterAll(async () => {
  await closeDb();
});

describe("create and activate", () => {
  it("creates a draft with a new renter, initial terms and a timeline event; the unit stays vacant", async () => {
    const { unitId } = await newUnit();
    const { tenancyId, status } = await createTenancy(db, owner, tenancyInput(unitId, { maintenanceCharge: "500", deposit: "15,000" }), { today: TODAY });
    expect(status).toBe("draft");
    const d = await getTenancyDetail(db, owner, tenancyId);
    expect(d.renters).toHaveLength(1);
    expect(d.renters[0]).toMatchObject({ fullName: "Sunita Devi", isPrimary: true });
    expect(d.terms).toEqual([expect.objectContaining({ effectiveFrom: "2027-01-01", rentPaise: 750000n, maintenanceChargePaise: 50000n, reason: "initial" })]);
    expect(d.tenancy.depositAgreedPaise).toBe(1500000n);
    expect(d.events.map((e) => e.type)).toEqual(["created"]);
    expect(await unitStatus(unitId)).toBe("vacant");
  });

  it("activating a started tenancy makes it active and the unit occupied", async () => {
    const { unitId } = await newUnit();
    const { tenancyId } = await createTenancy(db, owner, tenancyInput(unitId), { today: TODAY });
    expect(await activateTenancy(db, owner, tenancyId, { today: TODAY })).toBe("active");
    expect(await unitStatus(unitId)).toBe("occupied");
    await expect(activateTenancy(db, owner, tenancyId, { today: TODAY })).rejects.toBeInstanceOf(DomainError);
  });

  it("a future start is scheduled and reserves the unit; the daily job starts it", async () => {
    const { unitId } = await newUnit();
    const { tenancyId, status } = await createTenancy(db, owner, tenancyInput(unitId, { startDate: "2027-02-01", activate: true }), { today: TODAY });
    expect(status).toBe("scheduled");
    expect(await unitStatus(unitId)).toBe("reserved");
    // Manual unit changes are blocked while a tenancy holds the unit.
    await expect(setUnitStatus(db, owner, unitId, "maintenance")).rejects.toThrow(/upcoming tenancy/);

    expect((await advanceTenancyStatuses(db, { today: "2027-01-31", organizationId: owner.organizationId })).started).toBe(0);
    const r = await advanceTenancyStatuses(db, { today: "2027-02-01", organizationId: owner.organizationId });
    expect(r.started).toBeGreaterThanOrEqual(1);
    expect(await statusOf(tenancyId)).toBe("active");
    expect(await unitStatus(unitId)).toBe("occupied");
    // Idempotent.
    expect((await advanceTenancyStatuses(db, { today: "2027-02-01", organizationId: owner.organizationId })).started).toBe(0);
  });

  it("refuses inactive units, archived properties and archived renters", async () => {
    const { propertyId, unitId } = await newUnit();
    await setUnitStatus(db, owner, unitId, "inactive");
    await expect(createTenancy(db, owner, tenancyInput(unitId), { today: TODAY })).rejects.toThrow(/inactive/);

    const other = await newUnit();
    const { renterId } = await createRenter(db, owner, renterInput());
    const { tenancyId } = await createTenancy(db, owner, tenancyInput(other.unitId, { renterMode: "existing", renterId }), { today: TODAY });
    await cancelTenancy(db, owner, { tenancyId, reason: "test" }, { today: TODAY });
    await setRenterArchived(db, owner, renterId, true);
    await expect(createTenancy(db, owner, tenancyInput(other.unitId, { renterMode: "existing", renterId }), { today: TODAY })).rejects.toThrow(/archived/);

    await setPropertyArchived(db, owner, propertyId, true);
    await expect(createTenancy(db, owner, tenancyInput(unitId), { today: TODAY })).rejects.toThrow(/archived/);
  });

  it("an existing renter's mobile can't be reused for a new renter", async () => {
    const { unitId } = await newUnit();
    const r = renterInput();
    await createRenter(db, owner, r);
    await expect(createTenancy(db, owner, tenancyInput(unitId, { newRenterPhone: r.phoneNumber.slice(3) }), { today: TODAY })).rejects.toMatchObject({
      code: "DUPLICATE_PHONE",
    });
  });

  it("accountants can read but not create tenancies", async () => {
    const { unitId } = await newUnit();
    await expect(createTenancy(db, accountant, tenancyInput(unitId), { today: TODAY })).rejects.toBeInstanceOf(AccessDeniedError);
    expect((await listTenancies(db, accountant, listTenanciesQuerySchema.parse({}), { today: TODAY })).total).toBeGreaterThan(0);
  });
});

describe("no overlapping tenancies", () => {
  it("rejects an overlapping activation but allows back-to-back tenancies", async () => {
    const { unitId } = await newUnit();
    await createTenancy(db, owner, tenancyInput(unitId, { startDate: "2027-01-01", endDate: "2027-06-30", activate: true }), { today: TODAY });
    const overlap = await createTenancy(db, owner, tenancyInput(unitId, { startDate: "2027-06-30" }), { today: TODAY });
    await expect(activateTenancy(db, owner, overlap.tenancyId, { today: TODAY })).rejects.toMatchObject({ code: "TENANCY_OVERLAP" });
    const next = await createTenancy(db, owner, tenancyInput(unitId, { startDate: "2027-07-01" }), { today: TODAY });
    expect(await activateTenancy(db, owner, next.tenancyId, { today: TODAY })).toBe("scheduled");
    expect(await unitStatus(unitId)).toBe("occupied");
  });

  it("an open-ended tenancy blocks every later start", async () => {
    const { unitId } = await newUnit();
    await createTenancy(db, owner, tenancyInput(unitId, { activate: true }), { today: TODAY });
    const later = await createTenancy(db, owner, tenancyInput(unitId, { startDate: "2030-01-01" }), { today: TODAY });
    await expect(activateTenancy(db, owner, later.tenancyId, { today: TODAY })).rejects.toMatchObject({ code: "TENANCY_OVERLAP" });
  });

  it("CONCURRENCY: two simultaneous overlapping activations — exactly one succeeds", async () => {
    const { unitId } = await newUnit();
    const a = await createTenancy(db, owner, tenancyInput(unitId), { today: TODAY });
    const b = await createTenancy(db, owner, tenancyInput(unitId, { startDate: "2027-01-10" }), { today: TODAY });
    const results = await Promise.allSettled([activateTenancy(db, owner, a.tenancyId, { today: TODAY }), activateTenancy(db, owner, b.tenancyId, { today: TODAY })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toMatchObject({ code: "TENANCY_OVERLAP" });
  });

  it("the database constraint holds even if application checks are bypassed", async () => {
    const { unitId } = await newUnit();
    const a = await createTenancy(db, owner, tenancyInput(unitId, { activate: true }), { today: TODAY });
    const b = await createTenancy(db, owner, tenancyInput(unitId, { startDate: "2028-01-01" }), { today: TODAY });
    void a;
    await expect(db.update(tenancies).set({ status: "active" }).where(eq(tenancies.id, b.tenancyId))).rejects.toMatchObject({
      cause: expect.objectContaining({ code: "23P01" }),
    });
  });
});

describe("notice, renewal, rent changes, cancellation", () => {
  it("notice sets the move-out as the end date; withdrawing restores it", async () => {
    const { unitId } = await newUnit();
    const { tenancyId } = await createTenancy(db, owner, tenancyInput(unitId, { endDate: "2027-12-31", activate: true }), { today: TODAY });
    await expect(giveNotice(db, owner, { tenancyId, noticeGivenOn: TODAY, moveOutDate: "2028-01-31", givenBy: "renter" }, { today: TODAY })).rejects.toThrow(
      /after the current end date/,
    );
    await expect(giveNotice(db, owner, { tenancyId, noticeGivenOn: "2027-02-01", moveOutDate: "2027-03-01", givenBy: "renter" }, { today: TODAY })).rejects.toThrow(
      /future/,
    );
    await giveNotice(db, owner, { tenancyId, noticeGivenOn: TODAY, moveOutDate: "2027-02-14", givenBy: "renter" }, { today: TODAY });
    let d = await getTenancyDetail(db, owner, tenancyId);
    expect(d.tenancy).toMatchObject({ status: "notice_given", endDate: "2027-02-14", endDateBeforeNotice: "2027-12-31", noticeGivenBy: "renter" });
    expect(d.events[0]!.data).toMatchObject({ shortNotice: false });
    expect(await unitStatus(unitId)).toBe("occupied");
    await expect(renewTenancy(db, owner, { tenancyId, newEndDate: "2028-12-31" }, { today: TODAY })).rejects.toThrow(/Withdraw the notice/);

    await withdrawNotice(db, owner, tenancyId, { today: TODAY });
    d = await getTenancyDetail(db, owner, tenancyId);
    expect(d.tenancy).toMatchObject({ status: "active", endDate: "2027-12-31", noticeGivenOn: null });
  });

  it("withdrawing notice is refused when the unit has been re-let", async () => {
    const { unitId } = await newUnit();
    const { tenancyId } = await createTenancy(db, owner, tenancyInput(unitId, { activate: true }), { today: TODAY });
    await giveNotice(db, owner, { tenancyId, noticeGivenOn: TODAY, moveOutDate: "2027-02-28", givenBy: "landlord" }, { today: TODAY });
    await createTenancy(db, owner, tenancyInput(unitId, { startDate: "2027-03-01", activate: true }), { today: TODAY });
    await expect(withdrawNotice(db, owner, tenancyId, { today: TODAY })).rejects.toMatchObject({ code: "TENANCY_OVERLAP" });
  });

  it("renewal extends the term and adds renewal terms; old terms are kept and immutable", async () => {
    const { unitId } = await newUnit();
    const { tenancyId } = await createTenancy(db, owner, tenancyInput(unitId, { endDate: "2027-11-30", activate: true }), { today: TODAY });
    await expect(renewTenancy(db, owner, { tenancyId, newEndDate: "2027-10-31" }, { today: TODAY })).rejects.toThrow(/after the current one/);
    await renewTenancy(db, owner, { tenancyId, newEndDate: "2028-10-31", newRent: 800000n, note: "5% increase" }, { today: TODAY });
    const d = await getTenancyDetail(db, owner, tenancyId);
    expect(d.tenancy.endDate).toBe("2028-10-31");
    expect(d.terms.map((t) => [t.effectiveFrom, t.rentPaise, t.reason])).toEqual([
      ["2027-01-01", 750000n, "initial"],
      ["2027-12-01", 800000n, "renewal"],
    ]);
    await expect(db.update(tenancyTermsHistory).set({ rentPaise: 1n }).where(eq(tenancyTermsHistory.tenancyId, tenancyId))).rejects.toThrow();
    await expect(db.delete(tenancyTermsHistory).where(eq(tenancyTermsHistory.tenancyId, tenancyId))).rejects.toThrow();
    await expect(db.delete(tenancyEvents).where(eq(tenancyEvents.tenancyId, tenancyId))).rejects.toThrow();
  });

  it("rent revisions must be dated after the current terms", async () => {
    const { unitId } = await newUnit();
    const { tenancyId } = await createTenancy(db, owner, tenancyInput(unitId, { activate: true }), { today: TODAY });
    await reviseRent(db, owner, { tenancyId, effectiveFrom: "2027-04-01", rent: 780000n }, { today: TODAY });
    await expect(reviseRent(db, owner, { tenancyId, effectiveFrom: "2027-03-01", rent: 790000n }, { today: TODAY })).rejects.toThrow(/must start after/);
    const list = await listTenancies(db, owner, listTenanciesQuerySchema.parse({}), { today: "2027-05-01" });
    expect(list.rows.find((r) => r.id === tenancyId)?.currentRentPaise).toBe(780000n);
    const before = await listTenancies(db, owner, listTenanciesQuerySchema.parse({}), { today: TODAY });
    expect(before.rows.find((r) => r.id === tenancyId)?.currentRentPaise).toBe(750000n);
    // Regression: the unit page's single-table query must correlate on the tenancy, not the terms row.
    const onUnit = await listUnitTenancies(db, owner, unitId, { today: "2027-05-01" });
    expect(onUnit).toEqual([expect.objectContaining({ id: tenancyId, currentRentPaise: 780000n, primaryRenter: "Sunita Devi" })]);
  });

  it("cancelling releases the unit and keeps the record", async () => {
    const { unitId } = await newUnit();
    const { tenancyId } = await createTenancy(db, owner, tenancyInput(unitId, { activate: true }), { today: TODAY });
    await cancelTenancy(db, owner, { tenancyId, reason: "Entered by mistake" }, { today: TODAY });
    expect(await unitStatus(unitId)).toBe("vacant");
    const d = await getTenancyDetail(db, owner, tenancyId);
    expect(d.tenancy).toMatchObject({ status: "cancelled", cancelReason: "Entered by mistake" });
    await expect(cancelTenancy(db, owner, { tenancyId, reason: "again" }, { today: TODAY })).rejects.toBeInstanceOf(DomainError);
  });

  it("drafts can be edited, others can't; co-renters can be added and removed but not the main renter", async () => {
    const { unitId } = await newUnit();
    const { tenancyId } = await createTenancy(db, owner, tenancyInput(unitId), { today: TODAY });
    const terms = termsSchema.parse({ startDate: "2027-02-01", rent: "9000", dueDay: "7", graceDays: "0", noticePeriodDays: "60" });
    await updateDraft(db, owner, tenancyId, terms, { today: TODAY });
    let d = await getTenancyDetail(db, owner, tenancyId);
    expect(d.terms).toEqual([expect.objectContaining({ effectiveFrom: "2027-02-01", rentPaise: 900000n })]);
    expect(d.tenancy.dueDay).toBe(7);

    await addCoRenter(db, owner, { tenancyId, renter: { mode: "new", fullName: "Ramesh Yadav", phoneNumber: renterInput().phoneNumber } }, { today: TODAY });
    d = await getTenancyDetail(db, owner, tenancyId);
    expect(d.renters.map((r) => [r.fullName, r.isPrimary])).toEqual([
      ["Sunita Devi", true],
      ["Ramesh Yadav", false],
    ]);
    await expect(addCoRenter(db, owner, { tenancyId, renter: { mode: "existing", renterId: d.renters[1]!.renterId } }, { today: TODAY })).rejects.toThrow(/already/);
    await expect(removeCoRenter(db, owner, { tenancyId, renterId: d.renters[0]!.renterId }, { today: TODAY })).rejects.toThrow(/main renter/);
    await removeCoRenter(db, owner, { tenancyId, renterId: d.renters[1]!.renterId }, { today: TODAY });

    await activateTenancy(db, owner, tenancyId, { today: TODAY });
    await expect(updateDraft(db, owner, tenancyId, terms, { today: TODAY })).rejects.toThrow(/Only a draft/);
  });

  it("archiving a renter or property is blocked while a tenancy holds them", async () => {
    const { propertyId, unitId } = await newUnit();
    const { renterId } = await createRenter(db, owner, renterInput());
    await createTenancy(db, owner, tenancyInput(unitId, { renterMode: "existing", renterId, startDate: "2027-03-01", activate: true }), { today: TODAY });
    await expect(setRenterArchived(db, owner, renterId, true)).rejects.toThrow(/current or draft tenancy/);
    await expect(setPropertyArchived(db, owner, propertyId, true)).rejects.toThrow(/current or upcoming tenancies/);
    const [u] = await db.select().from(propertyUnits).where(and(eq(propertyUnits.id, unitId)));
    expect(u!.status).toBe("reserved");
  });
});
