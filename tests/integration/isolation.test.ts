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

/* ------------------------------------------------------------------ */
/* Milestone 3: renters and tenancies                                  */
/* ------------------------------------------------------------------ */
describe("renter and tenancy isolation", () => {
  it("another organization's renters and tenancies are indistinguishable from missing ones", async () => {
    const { createProperty } = await import("@/features/properties/service");
    const { createUnit } = await import("@/features/units/service");
    const { createRenter, getAccessibleRenter, updateRenter, setRenterArchived, listRenters } = await import("@/features/renters/service");
    const { listRentersQuerySchema } = await import("@/features/renters/validation");
    const t = await import("@/features/tenancies/service");
    const { listTenanciesQuerySchema } = await import("@/features/tenancies/validation");
    const { orgContext, propertyInput, unitInput, renterInput, tenancyInput } = await import("../support/factories");
    const a = await orgContext(ownerA, orgA);
    const b = await orgContext(ownerB, orgB);

    const rIn = renterInput({ fullName: "Only In A Renter" });
    const { renterId } = await createRenter(db, a, rIn);
    const { propertyId } = await createProperty(db, a, propertyInput());
    const { unitId } = await createUnit(db, a, propertyId, unitInput());
    const { tenancyId } = await t.createTenancy(db, a, tenancyInput(unitId, { renterMode: "existing", renterId, activate: true }), { today: "2027-01-15" });

    await expect(getAccessibleRenter(db, b, renterId)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(updateRenter(db, b, renterId, rIn)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(setRenterArchived(db, b, renterId, true)).rejects.toBeInstanceOf(AccessDeniedError);
    expect((await listRenters(db, b, listRentersQuerySchema.parse({ q: "Only In A" }))).total).toBe(0);

    const opts = { today: "2027-01-15" };
    await expect(t.getTenancyDetail(db, b, tenancyId)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(t.activateTenancy(db, b, tenancyId, opts)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(t.giveNotice(db, b, { tenancyId, noticeGivenOn: "2027-01-15", moveOutDate: "2027-02-15", givenBy: "renter" }, opts)).rejects.toBeInstanceOf(
      AccessDeniedError,
    );
    await expect(t.renewTenancy(db, b, { tenancyId, newEndDate: "2029-01-01" }, opts)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(t.reviseRent(db, b, { tenancyId, effectiveFrom: "2027-06-01", rent: 1n }, opts)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(t.cancelTenancy(db, b, { tenancyId, reason: "hostile" }, opts)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(t.addCoRenter(db, b, { tenancyId, renter: { mode: "existing", renterId } }, opts)).rejects.toBeInstanceOf(AccessDeniedError);
    expect((await t.listTenancies(db, b, listTenanciesQuerySchema.parse({}), opts)).total).toBe(0);
    expect(await t.listUnitTenancies(db, b, unitId, opts)).toEqual([]);

    // B can't start a tenancy on A's unit, or attach A's renter to its own tenancy.
    await expect(t.createTenancy(db, b, tenancyInput(unitId), opts)).rejects.toBeInstanceOf(AccessDeniedError);
    const bProp = await createProperty(db, b, propertyInput());
    const bUnit = await createUnit(db, b, bProp.propertyId, unitInput());
    await expect(t.createTenancy(db, b, tenancyInput(bUnit.unitId, { renterMode: "existing", renterId }), opts)).rejects.toBeInstanceOf(AccessDeniedError);
    const bT = await t.createTenancy(db, b, tenancyInput(bUnit.unitId), opts);
    await expect(t.addCoRenter(db, b, { tenancyId: bT.tenancyId, renter: { mode: "existing", renterId } }, opts)).rejects.toBeInstanceOf(AccessDeniedError);
  });
});

describe("property manager scoping for renters and tenancies", () => {
  it("sees tenancies and renters only for assigned properties, plus renters they added", async () => {
    const { createProperty, setPropertyAssignments } = await import("@/features/properties/service");
    const { createUnit } = await import("@/features/units/service");
    const { createRenter, getAccessibleRenter, listRenters } = await import("@/features/renters/service");
    const { listRentersQuerySchema } = await import("@/features/renters/validation");
    const t = await import("@/features/tenancies/service");
    const { listTenanciesQuerySchema } = await import("@/features/tenancies/validation");
    const { orgContext, propertyInput, unitInput, renterInput, tenancyInput } = await import("../support/factories");
    const opts = { today: "2027-01-15" };

    const owner = await orgContext(ownerA, orgA);
    const pmUser = (await createTestUser("Tenancy PM")).id;
    const pmMember = await addMember(orgA, pmUser, "property_manager");
    const pm = await orgContext(pmUser, orgA);

    const mine = await createProperty(db, owner, propertyInput());
    const theirs = await createProperty(db, owner, propertyInput());
    await setPropertyAssignments(db, owner, mine.propertyId, [pmMember]);
    const myUnit = await createUnit(db, owner, mine.propertyId, unitInput());
    const theirUnit = await createUnit(db, owner, theirs.propertyId, unitInput());

    const myT = await t.createTenancy(db, owner, tenancyInput(myUnit.unitId, { newRenterName: "Visible Renter", activate: true }), opts);
    const theirT = await t.createTenancy(db, owner, tenancyInput(theirUnit.unitId, { newRenterName: "Hidden Renter", activate: true }), opts);
    const loose = await createRenter(db, owner, renterInput({ fullName: "Unattached Renter" }));

    const list = await t.listTenancies(db, pm, listTenanciesQuerySchema.parse({}), opts);
    expect(list.rows.map((r) => r.id)).toEqual([myT.tenancyId]);
    await expect(t.getTenancyDetail(db, pm, theirT.tenancyId)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(t.giveNotice(db, pm, { tenancyId: theirT.tenancyId, noticeGivenOn: "2027-01-15", moveOutDate: "2027-02-15", givenBy: "renter" }, opts)).rejects.toBeInstanceOf(
      AccessDeniedError,
    );
    await expect(t.createTenancy(db, pm, tenancyInput(theirUnit.unitId), opts)).rejects.toBeInstanceOf(AccessDeniedError);

    const visible = (await listRenters(db, pm, listRentersQuerySchema.parse({}))).rows.map((r) => r.fullName);
    expect(visible).toContain("Visible Renter");
    expect(visible).not.toContain("Hidden Renter");
    await expect(getAccessibleRenter(db, pm, loose.renterId)).rejects.toBeInstanceOf(AccessDeniedError);

    // A renter the PM adds is visible to them, and can be put on a tenancy in an assigned property.
    const own = await createRenter(db, pm, renterInput({ fullName: "PM Added Renter" }));
    expect((await getAccessibleRenter(db, pm, own.renterId)).fullName).toBe("PM Added Renter");
    const unit2 = await createUnit(db, owner, mine.propertyId, unitInput());
    await t.createTenancy(db, pm, tenancyInput(unit2.unitId, { renterMode: "existing", renterId: own.renterId, activate: true }), opts);
  });
});

/* ------------------------------------------------------------------ */
/* Milestone 4: invoices, payments, receipts, deposits, move-out       */
/* ------------------------------------------------------------------ */
describe("billing isolation", () => {
  it("another organization's invoices, payments, receipts and deposits are indistinguishable from missing ones", async () => {
    const { randomUUID } = await import("node:crypto");
    const { createProperty } = await import("@/features/properties/service");
    const { createUnit } = await import("@/features/units/service");
    const t = await import("@/features/tenancies/service");
    const inv = await import("@/features/invoices/service");
    const { listInvoicesQuerySchema } = await import("@/features/invoices/validation");
    const p = await import("@/features/payments/service");
    const { listPaymentsQuerySchema, recordPaymentSchema } = await import("@/features/payments/validation");
    const dep = await import("@/features/deposits/service");
    const { moveOutSchema, recordDepositSchema } = await import("@/features/deposits/validation");
    const { orgContext, propertyInput, unitInput, tenancyInput } = await import("../support/factories");
    const opts = { today: "2027-01-15" };
    const a = await orgContext(ownerA, orgA);
    const b = await orgContext(ownerB, orgB);

    const { propertyId } = await createProperty(db, a, propertyInput());
    const { unitId } = await createUnit(db, a, propertyId, unitInput());
    const { tenancyId } = await t.createTenancy(db, a, tenancyInput(unitId, { activate: true }), opts);
    const [invoice] = (await inv.listInvoices(db, a, listInvoicesQuerySchema.parse({ view: "all" }), { ...opts, tenancyId })).rows;
    const payIn = (ctxTenancy: string) => recordPaymentSchema.parse({ tenancyId: ctxTenancy, amount: "100", method: "cash", paidOn: opts.today, idempotencyKey: randomUUID() });
    const { paymentId, receiptId } = await p.recordPayment(db, a, payIn(tenancyId), opts);
    await dep.recordDeposit(db, a, recordDepositSchema.parse({ tenancyId, kind: "received", amount: "1000", method: "cash", occurredOn: opts.today }), opts);

    const denied = (x: Promise<unknown>) => expect(x).rejects.toBeInstanceOf(AccessDeniedError);
    await denied(inv.getInvoiceDetail(db, b, invoice!.id));
    await denied(inv.adjustInvoice(db, b, { invoiceId: invoice!.id, direction: "charge", amount: 1n, description: "hostile" }));
    await denied(inv.voidInvoice(db, b, { invoiceId: invoice!.id, reason: "hostile" }));
    await denied(inv.generateDueInvoices(db, b, tenancyId, opts));
    await denied(inv.createChargeInvoice(db, b, { tenancyId, description: "hostile", amount: 1n, dueDate: "2027-02-01" }, opts));
    await denied(inv.getTenancyAccount(db, b, tenancyId));
    await denied(p.recordPayment(db, b, payIn(tenancyId), opts));
    await denied(p.getPaymentDetail(db, b, paymentId));
    await denied(p.reversePayment(db, b, { paymentId, reason: "hostile" }));
    await denied(p.getReceipt(db, b, receiptId!));
    await denied(dep.recordDeposit(db, b, recordDepositSchema.parse({ tenancyId, kind: "received", amount: "1", method: "cash", occurredOn: opts.today }), opts));
    await denied(dep.listDepositTransactions(db, b, tenancyId));
    await denied(dep.getMoveOutPreview(db, b, { tenancyId, moveOutDate: opts.today }, opts));
    await denied(dep.moveOut(db, b, moveOutSchema.parse({ tenancyId, moveOutDate: opts.today, handoverComplete: true }), opts));
    expect((await inv.listInvoices(db, b, listInvoicesQuerySchema.parse({ view: "all" }), opts)).total).toBe(0);
    expect((await p.listPayments(db, b, listPaymentsQuerySchema.parse({}))).total).toBe(0);
    const overview = await inv.getBillingOverview(db, b, opts);
    expect([overview.outstandingPaise, overview.depositsHeldPaise, overview.collectedThisMonthPaise]).toEqual([0n, 0n, 0n]);

    // A payment ID from org A can't be replayed into org B through the idempotency key either.
    const key = recordPaymentSchema.parse({ tenancyId, amount: "1", method: "cash", paidOn: opts.today, idempotencyKey: randomUUID() });
    await p.recordPayment(db, a, key, opts);
    const bProp = await createProperty(db, b, propertyInput());
    const bUnit = await createUnit(db, b, bProp.propertyId, unitInput());
    const bT = await t.createTenancy(db, b, tenancyInput(bUnit.unitId, { activate: true }), opts);
    const bRes = await p.recordPayment(db, b, { ...key, tenancyId: bT.tenancyId }, opts);
    expect(bRes.replayed).toBe(false);
  });

  it("a property manager sees billing only for assigned properties", async () => {
    const { randomUUID } = await import("node:crypto");
    const { createProperty, setPropertyAssignments } = await import("@/features/properties/service");
    const { createUnit } = await import("@/features/units/service");
    const t = await import("@/features/tenancies/service");
    const inv = await import("@/features/invoices/service");
    const { listInvoicesQuerySchema } = await import("@/features/invoices/validation");
    const p = await import("@/features/payments/service");
    const { listPaymentsQuerySchema, recordPaymentSchema } = await import("@/features/payments/validation");
    const { orgContext, propertyInput, unitInput, tenancyInput } = await import("../support/factories");
    const opts = { today: "2027-01-15" };
    const owner = await orgContext(ownerA, orgA);
    const pmUser = (await createTestUser("Billing PM")).id;
    const pmMember = await addMember(orgA, pmUser, "property_manager");
    const pm = await orgContext(pmUser, orgA);

    const mine = await createProperty(db, owner, propertyInput());
    const theirs = await createProperty(db, owner, propertyInput());
    await setPropertyAssignments(db, owner, mine.propertyId, [pmMember]);
    const myT = await t.createTenancy(db, owner, tenancyInput((await createUnit(db, owner, mine.propertyId, unitInput())).unitId, { activate: true }), opts);
    const theirT = await t.createTenancy(db, owner, tenancyInput((await createUnit(db, owner, theirs.propertyId, unitInput())).unitId, { activate: true }), opts);
    const pay = (tenancyId: string) => recordPaymentSchema.parse({ tenancyId, amount: "100", method: "cash", paidOn: opts.today, idempotencyKey: randomUUID() });
    const theirPay = await p.recordPayment(db, owner, pay(theirT.tenancyId), opts);
    await p.recordPayment(db, pm, pay(myT.tenancyId), opts);

    const invs = await inv.listInvoices(db, pm, listInvoicesQuerySchema.parse({ view: "all" }), opts);
    expect(new Set(invs.rows.map((r) => r.tenancyId))).toEqual(new Set([myT.tenancyId]));
    expect((await p.listPayments(db, pm, listPaymentsQuerySchema.parse({}))).rows.every((r) => r.tenancyId === myT.tenancyId)).toBe(true);
    await expect(p.recordPayment(db, pm, pay(theirT.tenancyId), opts)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(p.getPaymentDetail(db, pm, theirPay.paymentId)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(p.getReceipt(db, pm, theirPay.receiptId!)).rejects.toBeInstanceOf(AccessDeniedError);
    // Property managers can't reverse payments or void invoices (roles.ts).
    await expect(p.reversePayment(db, pm, { paymentId: theirPay.paymentId, reason: "nope" })).rejects.toBeInstanceOf(AccessDeniedError);
  });
});

describe("M5 isolation: portal, maintenance, expenses, notifications", () => {
  it("another organization's tickets, expenses, portal invitations and notifications are indistinguishable from missing ones", async () => {
    const { createProperty } = await import("@/features/properties/service");
    const { createUnit } = await import("@/features/units/service");
    const t = await import("@/features/tenancies/service");
    const inv = await import("@/features/invoices/service");
    const { listInvoicesQuerySchema } = await import("@/features/invoices/validation");
    const m = await import("@/features/maintenance/service");
    const { createTicketSchema, listTicketsQuerySchema } = await import("@/features/maintenance/validation");
    const ex = await import("@/features/expenses/service");
    const { createExpenseSchema, listExpensesQuerySchema } = await import("@/features/expenses/validation");
    const portal = await import("@/features/portal/invitations");
    const n = await import("@/features/notifications/service");
    const { orgContext, propertyInput, unitInput, tenancyInput } = await import("../support/factories");
    const opts = { today: "2027-01-15" };
    const a = await orgContext(ownerA, orgA);
    const b = await orgContext(ownerB, orgB);

    const { propertyId } = await createProperty(db, a, propertyInput());
    const { unitId } = await createUnit(db, a, propertyId, unitInput());
    const { tenancyId } = await t.createTenancy(db, a, tenancyInput(unitId, { activate: true }), opts);
    const renterId = (await t.getTenancyDetail(db, a, tenancyId)).renters[0]!.renterId;
    const [invoice] = (await inv.listInvoices(db, a, listInvoicesQuerySchema.parse({ view: "all" }), { ...opts, tenancyId })).rows;
    const { ticketId } = await m.createTicket(db, a, createTicketSchema.parse({ unitId, title: "Leaking tap" }));
    const { expenseId } = await ex.createExpense(db, a, createExpenseSchema.parse({ propertyId, category: "repairs", amount: "500", expenseDate: opts.today }), opts);
    await portal.createPortalInvitation(db, a, renterId);
    await n.sendManualReminder(db, a, invoice!.id, opts);

    const denied = (x: Promise<unknown>) => expect(x).rejects.toBeInstanceOf(AccessDeniedError);
    await denied(m.getTicket(db, b, ticketId));
    await denied(m.updateTicket(db, b, { ticketId, status: "closed" }));
    await denied(m.addStaffComment(db, b, { ticketId, body: "hostile", internal: false }));
    await denied(m.createTicket(db, b, createTicketSchema.parse({ unitId, title: "Hostile ticket" })));
    await denied(ex.voidExpense(db, b, { expenseId, reason: "hostile" }));
    await denied(ex.createExpense(db, b, createExpenseSchema.parse({ propertyId, category: "repairs", amount: "1", expenseDate: opts.today }), opts));
    await denied(portal.createPortalInvitation(db, b, renterId));
    await denied(portal.revokePortalAccess(db, b, renterId));
    await denied(portal.getPortalStatus(db, b, renterId));
    await denied(n.sendManualReminder(db, b, invoice!.id, opts));

    expect((await m.listTickets(db, b, listTicketsQuerySchema.parse({ view: "all" }))).total).toBe(0);
    expect(await m.countActiveTickets(db, b)).toEqual({ active: 0, urgent: 0 });
    expect((await ex.listExpenses(db, b, listExpensesQuerySchema.parse({ showVoid: "1" }))).rows).toHaveLength(0);
    expect(await ex.sumExpenses(db, b, "2027-01-01", "2027-01-31")).toBe(0n);
    expect((await n.listNotificationLog(db, b, { view: "all", page: 1 })).total).toBe(0);
    expect(await n.listStaffInbox(db, b)).toEqual([]);
  });
});

describe("M6 isolation: reports", () => {
  it("no report or CSV ever includes another organization's figures, even with its property ID", async () => {
    const { createProperty } = await import("@/features/properties/service");
    const { createUnit } = await import("@/features/units/service");
    const t = await import("@/features/tenancies/service");
    const { recordPayment } = await import("@/features/payments/service");
    const { recordPaymentSchema } = await import("@/features/payments/validation");
    const { REPORT_TYPES } = await import("@/features/reports/definitions");
    const { runReport, reportToCsv } = await import("@/features/reports/service");
    const { reportQuerySchema } = await import("@/features/reports/validation");
    const { orgContext, propertyInput, unitInput, tenancyInput } = await import("../support/factories");
    const opts = { today: "2027-01-15" };
    const a = await orgContext(ownerA, orgA);
    const b = await orgContext(ownerB, orgB);

    const { propertyId } = await createProperty(db, a, propertyInput({ name: "Secret Heights" }));
    const { unitId } = await createUnit(db, a, propertyId, unitInput());
    const { tenancyId } = await t.createTenancy(db, a, tenancyInput(unitId, { activate: true, startDate: "2027-01-01" }), opts);
    await recordPayment(db, a, recordPaymentSchema.parse({ tenancyId, amount: "4321", method: "upi", paidOn: "2027-01-05", idempotencyKey: newId() }), opts);

    for (const type of REPORT_TYPES) {
      for (const q of [{}, { propertyId }]) {
        const r = await runReport(db, b, type, reportQuerySchema.parse({ from: "2027-01-01", to: "2027-01-31", ...q }), opts);
        const csv = reportToCsv(r);
        expect(csv, type).not.toContain("Secret Heights");
        expect(csv, type).not.toContain("4321");
        expect(csv, type).not.toContain(propertyId);
      }
    }
  });
});
