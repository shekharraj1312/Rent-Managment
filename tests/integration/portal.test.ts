import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { closeDb, db } from "@/server/db";
import { expenses, maintenanceComments, notifications, portalInvitations, renterUserLinks } from "@/db/schema";
import { DomainError } from "@/server/actions";
import { AccessDeniedError } from "@/server/permissions/errors";
import type { OrgContext } from "@/server/permissions/context";
import { resolveRenterContext, type RenterContext } from "@/server/permissions/renter-context";
import { createProperty } from "@/features/properties/service";
import { createUnit } from "@/features/units/service";
import { createTenancy, getTenancyDetail } from "@/features/tenancies/service";
import { listInvoices } from "@/features/invoices/service";
import { recordPayment } from "@/features/payments/service";
import { recordPaymentSchema } from "@/features/payments/validation";
import { claimPortalInvitation, createPortalInvitation, getPortalInvitationPreview, getPortalStatus, revokePortalAccess } from "@/features/portal/invitations";
import { getMyContact, getMyInvoice, getMyReceipt, getMyTenancy, listMyInvoices, listMyPayments, listMyTenancies, updateMyContact } from "@/features/portal/service";
import { portalContactSchema } from "@/features/portal/validation";
import { addStaffComment, commentOnMyTicket, createTicket, getMyTicket, getTicket, listMyTickets, listTickets, raiseTicket, updateTicket } from "@/features/maintenance/service";
import { createTicketSchema, listTicketsQuerySchema, raiseTicketSchema } from "@/features/maintenance/validation";
import { createExpense, listExpenses, sumExpenses, voidExpense } from "@/features/expenses/service";
import { createExpenseSchema, listExpensesQuerySchema } from "@/features/expenses/validation";
import {
  countRenterUnread,
  countStaffUnread,
  listNotificationLog,
  listRenterInbox,
  listStaffInbox,
  markRenterRead,
  runReminders,
  sendManualReminder,
} from "@/features/notifications/service";
import { setPropertyAssignments } from "@/features/properties/service";
import { addMember, createTestOrganization, createTestUser, orgContext, propertyInput, tenancyInput, testPhone, unitInput } from "../support/factories";

const TODAY = "2027-01-15";
let owner: OrgContext;
let manager: OrgContext;
let otherOwner: OrgContext;

// Emails go to the dev console provider; keep test output quiet.
vi.spyOn(console, "info").mockImplementation(() => {});

async function activeTenancy(ctx: OrgContext, overrides: Parameters<typeof tenancyInput>[1] = {}) {
  const { propertyId } = await createProperty(db, ctx, propertyInput());
  const { unitId } = await createUnit(db, ctx, propertyId, unitInput());
  const phone = testPhone();
  const { tenancyId } = await createTenancy(db, ctx, tenancyInput(unitId, { activate: true, newRenterPhone: phone.slice(3), ...overrides }), { today: TODAY });
  const d = await getTenancyDetail(db, ctx, tenancyId);
  return { tenancyId, unitId, propertyId, renterId: d.renters[0]!.renterId, phone };
}

/** Invites a renter and claims the link as a fresh user with that verified mobile. */
async function portalRenter(ctx: OrgContext, renterId: string, phone: string): Promise<RenterContext> {
  const { token } = await createPortalInvitation(db, ctx, renterId);
  const u = await createTestUser("Renter", { phoneNumber: phone });
  await claimPortalInvitation(db, { userId: u.id, token });
  return (await resolveRenterContext(db, u.id))!;
}

const pay = (ctx: OrgContext, tenancyId: string, amount: string) =>
  recordPayment(db, ctx, recordPaymentSchema.parse({ tenancyId, amount, method: "upi", paidOn: TODAY, idempotencyKey: randomUUID() }), { today: TODAY });

beforeAll(async () => {
  const u = await createTestUser("Owner");
  const orgId = await createTestOrganization(u.id, "Portal Org");
  owner = await orgContext(u.id, orgId);
  const m = await createTestUser("Manager");
  await addMember(orgId, m.id, "property_manager");
  manager = await orgContext(m.id, orgId);
  const o = await createTestUser("Other owner");
  otherOwner = await orgContext(o.id, await createTestOrganization(o.id, "Other Org"));
});

afterAll(async () => {
  await closeDb();
});

describe("portal claim flow", () => {
  it("links a renter only when the token is valid and the verified mobile matches", async () => {
    const t = await activeTenancy(owner);
    const { token } = await createPortalInvitation(db, owner, t.renterId);
    const preview = await getPortalInvitationPreview(db, token);
    expect(preview).toMatchObject({ organizationName: "Portal Org", renterFirstName: "Sunita", state: "valid" });
    expect(preview!.maskedPhone).not.toContain(t.phone.slice(3, 9));

    const stranger = await createTestUser("Stranger", { phoneNumber: testPhone() });
    await expect(claimPortalInvitation(db, { userId: stranger.id, token })).rejects.toMatchObject({ code: "INVITE_WRONG_ACCOUNT" });
    const noPhone = await createTestUser("Email only");
    await expect(claimPortalInvitation(db, { userId: noPhone.id, token })).rejects.toMatchObject({ code: "INVITE_WRONG_ACCOUNT" });

    const renterUser = await createTestUser("Renter", { phoneNumber: t.phone });
    await claimPortalInvitation(db, { userId: renterUser.id, token });
    const rctx = await resolveRenterContext(db, renterUser.id);
    expect(rctx!.links).toEqual([expect.objectContaining({ organizationId: owner.organizationId, renterId: t.renterId })]);
    expect((await getPortalStatus(db, owner, t.renterId)).linkedSince).toBeInstanceOf(Date);

    // Single use.
    await expect(claimPortalInvitation(db, { userId: renterUser.id, token })).rejects.toMatchObject({ code: "INVITE_USED" });
    await expect(createPortalInvitation(db, owner, t.renterId)).rejects.toThrow(/already uses the portal/);
  });

  it("a new link replaces the old one; expired links fail", async () => {
    const t = await activeTenancy(owner);
    const first = await createPortalInvitation(db, owner, t.renterId);
    const second = await createPortalInvitation(db, owner, t.renterId);
    const u = await createTestUser("Renter", { phoneNumber: t.phone });
    await expect(claimPortalInvitation(db, { userId: u.id, token: first.token })).rejects.toMatchObject({ code: "INVITE_REVOKED" });
    await db.update(portalInvitations).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(portalInvitations.id, second.invitationId));
    await expect(claimPortalInvitation(db, { userId: u.id, token: second.token })).rejects.toMatchObject({ code: "INVITE_EXPIRED" });
    expect(await getPortalInvitationPreview(db, "x".repeat(43))).toBeNull();
  });

  it("refuses an invitation before the renter has an activated tenancy", async () => {
    const { propertyId } = await createProperty(db, owner, propertyInput());
    const { unitId } = await createUnit(db, owner, propertyId, unitInput());
    const { tenancyId } = await createTenancy(db, owner, tenancyInput(unitId), { today: TODAY }); // draft
    const d = await getTenancyDetail(db, owner, tenancyId);
    await expect(createPortalInvitation(db, owner, d.renters[0]!.renterId)).rejects.toThrow(/Activate a tenancy/);
  });

  it("revoking access ends the link at once, and the link can't be repointed", async () => {
    const t = await activeTenancy(owner);
    const r = await portalRenter(owner, t.renterId, t.phone);
    await revokePortalAccess(db, owner, t.renterId);
    expect(await resolveRenterContext(db, r.userId)).toBeNull();
    const [link] = await db.select().from(renterUserLinks).where(eq(renterUserLinks.renterId, t.renterId));
    await expect(db.update(renterUserLinks).set({ revokedAt: null }).where(eq(renterUserLinks.id, link!.id))).rejects.toThrow();
    await expect(db.delete(renterUserLinks).where(eq(renterUserLinks.id, link!.id))).rejects.toThrow();
  });
});

describe("EXIT CRITERION: a renter sees only their own tenancy", () => {
  it("lists, reads and downloads only what belongs to the renter's own tenancies", async () => {
    const mine = await activeTenancy(owner);
    const neighbour = await activeTenancy(owner); // same landlord, different renter
    const elsewhere = await activeTenancy(otherOwner); // different organization
    const me = await portalRenter(owner, mine.renterId, mine.phone);

    await pay(owner, mine.tenancyId, "1000");
    await pay(owner, neighbour.tenancyId, "2000");
    await pay(otherOwner, elsewhere.tenancyId, "3000");

    const tenancies = await listMyTenancies(db, me, { today: TODAY });
    expect(tenancies.map((t) => t.id)).toEqual([mine.tenancyId]);
    expect(tenancies[0]).toMatchObject({ organizationName: "Portal Org", rentNowPaise: 750000n, owedPaise: 650000n, live: true });

    const invs = await listMyInvoices(db, me);
    expect(invs.length).toBeGreaterThan(0);
    expect(new Set(invs.map((i) => i.tenancyId))).toEqual(new Set([mine.tenancyId]));
    const pays = await listMyPayments(db, me);
    expect(pays.map((p) => p.amountPaise)).toEqual([100000n]);
    await getMyReceipt(db, me, pays[0]!.receiptId!);

    // Someone else's records give the same generic denial as a missing one.
    const theirInvoice = (await listInvoices(db, owner, { view: "all", q: undefined, page: 1 }, { today: TODAY, tenancyId: neighbour.tenancyId })).rows[0]!;
    const foreignInvoice = (await listInvoices(db, otherOwner, { view: "all", q: undefined, page: 1 }, { today: TODAY, tenancyId: elsewhere.tenancyId })).rows[0]!;
    for (const id of [theirInvoice.id, foreignInvoice.id, randomUUID()]) {
      await expect(getMyInvoice(db, me, id)).rejects.toBeInstanceOf(AccessDeniedError);
    }
    for (const id of [neighbour.tenancyId, elsewhere.tenancyId]) {
      await expect(getMyTenancy(db, me, id)).rejects.toBeInstanceOf(AccessDeniedError);
    }
    const ownerPays = await db.execute<{ id: string }>(sql`select r.id from rent_receipts r join payments p on p.id = r.payment_id where p.tenancy_id in (${neighbour.tenancyId}, ${elsewhere.tenancyId})`);
    expect(ownerPays.rows).toHaveLength(2);
    for (const { id } of ownerPays.rows) await expect(getMyReceipt(db, me, id)).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("a co-renter sees the shared tenancy; draft and cancelled tenancies stay hidden", async () => {
    const t = await activeTenancy(owner);
    const me = await portalRenter(owner, t.renterId, t.phone);
    // A draft on another unit for the same renter.
    const { propertyId } = await createProperty(db, owner, propertyInput());
    const { unitId } = await createUnit(db, owner, propertyId, unitInput());
    await createTenancy(db, owner, tenancyInput(unitId, { renterMode: "existing", renterId: t.renterId }), { today: TODAY });
    expect((await listMyTenancies(db, me, { today: TODAY })).map((x) => x.id)).toEqual([t.tenancyId]);
  });

  it("the same person renting from two landlords sees both, each under its landlord", async () => {
    const phone = testPhone();
    const a = await activeTenancy(owner, { newRenterPhone: phone.slice(3) });
    const b = await activeTenancy(otherOwner, { newRenterPhone: phone.slice(3) });
    const u = await createTestUser("Two homes", { phoneNumber: phone });
    for (const [ctx, renterId] of [
      [owner, a.renterId],
      [otherOwner, b.renterId],
    ] as const) {
      const { token } = await createPortalInvitation(db, ctx, renterId);
      await claimPortalInvitation(db, { userId: u.id, token });
    }
    const me = (await resolveRenterContext(db, u.id))!;
    expect(new Set((await listMyTenancies(db, me, { today: TODAY })).map((t) => t.organizationName))).toEqual(new Set(["Portal Org", "Other Org"]));
  });

  it("renters update only their email and contact preference", async () => {
    const t = await activeTenancy(owner);
    const me = await portalRenter(owner, t.renterId, t.phone);
    await updateMyContact(db, me, portalContactSchema.parse({ email: "Sunita@Example.in", communicationPreference: "email" }));
    expect(await getMyContact(db, me)).toEqual([expect.objectContaining({ email: "sunita@example.in", communicationPreference: "email", phoneNumber: t.phone })]);
  });
});

describe("maintenance", () => {
  it("renter raises a request, staff are notified, replies and status reach the renter, internal notes don't", async () => {
    const t = await activeTenancy(owner);
    const me = await portalRenter(owner, t.renterId, t.phone);
    const before = await countStaffUnread(db, owner);
    const { ticketId } = await raiseTicket(db, me, raiseTicketSchema.parse({ tenancyId: t.tenancyId, title: "Kitchen tap leaking", category: "plumbing" }));
    expect(await countStaffUnread(db, owner)).toBe(before + 1);
    expect((await listStaffInbox(db, owner))[0]).toMatchObject({ kind: "maintenance_raised", link: `/maintenance/${ticketId}` });
    // Property manager not assigned to this property isn't told.
    expect((await listStaffInbox(db, manager)).some((n) => n.link === `/maintenance/${ticketId}`)).toBe(false);

    await addStaffComment(db, owner, { ticketId, body: "Plumber quoted ₹800", internal: true });
    await updateTicket(db, owner, { ticketId, status: "in_progress", note: "Plumber coming tomorrow at 10" });
    const mine = await getMyTicket(db, me, ticketId);
    expect(mine.ticket.status).toBe("in_progress");
    expect(mine.comments.map((c) => c.body)).toEqual(["Plumber coming tomorrow at 10"]);
    expect((await getTicket(db, owner, ticketId)).comments).toHaveLength(2);
    expect(await countRenterUnread(db, me)).toBe(1);
    await markRenterRead(db, me);
    expect(await countRenterUnread(db, me)).toBe(0);

    await commentOnMyTicket(db, me, { ticketId, body: "Thank you" });
    await updateTicket(db, owner, { ticketId, status: "resolved" });
    await expect(updateTicket(db, owner, { ticketId, status: "resolved" })).rejects.toThrow(/Nothing to change/);
    await updateTicket(db, owner, { ticketId, status: "closed" });
    await expect(commentOnMyTicket(db, me, { ticketId, body: "Leaking again" })).rejects.toThrow(/closed/);
    await updateTicket(db, owner, { ticketId, status: "open", note: "Reopened" });
    expect((await getTicket(db, owner, ticketId)).ticket).toMatchObject({ status: "open", resolvedAt: null, closedAt: null });

    // The thread is append-only.
    await expect(db.update(maintenanceComments).set({ body: "edited" }).where(eq(maintenanceComments.ticketId, ticketId))).rejects.toThrow();
  });

  it("renters can't see or comment on other tenancies' requests, or raise for a past home", async () => {
    const a = await activeTenancy(owner);
    const b = await activeTenancy(owner);
    const ra = await portalRenter(owner, a.renterId, a.phone);
    const { ticketId } = await createTicket(db, owner, createTicketSchema.parse({ unitId: b.unitId, title: "Fix gate latch" }));
    expect((await getTicket(db, owner, ticketId)).ticket.tenancyId).toBe(b.tenancyId);
    expect(await listMyTickets(db, ra)).toEqual([]);
    await expect(getMyTicket(db, ra, ticketId)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(commentOnMyTicket(db, ra, { ticketId, body: "hi" })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(raiseTicket(db, ra, raiseTicketSchema.parse({ tenancyId: b.tenancyId, title: "Not my flat" }))).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("property managers see requests for assigned properties only", async () => {
    const t = await activeTenancy(owner);
    const { ticketId } = await createTicket(db, owner, createTicketSchema.parse({ unitId: t.unitId, title: "Paint stairwell", priority: "high" }));
    const q = listTicketsQuerySchema.parse({});
    expect((await listTickets(db, manager, q)).rows.some((r) => r.id === ticketId)).toBe(false);
    await expect(getTicket(db, manager, ticketId)).rejects.toBeInstanceOf(AccessDeniedError);
    await setPropertyAssignments(db, owner, t.propertyId, [manager.memberId]);
    expect((await listTickets(db, manager, q)).rows.some((r) => r.id === ticketId)).toBe(true);
  });
});

describe("expenses", () => {
  it("records, totals and voids; never edited or deleted", async () => {
    const t = await activeTenancy(owner);
    const { expenseId } = await createExpense(
      db,
      owner,
      createExpenseSchema.parse({ propertyId: t.propertyId, unitId: t.unitId, category: "plumbing", amount: "800", expenseDate: TODAY, payee: "Ramu Plumber" }),
      { today: TODAY },
    );
    await createExpense(db, owner, createExpenseSchema.parse({ propertyId: t.propertyId, category: "property_tax", amount: "4,200.50", expenseDate: "2027-01-02" }), { today: TODAY });
    const list = await listExpenses(db, owner, listExpensesQuerySchema.parse({ propertyId: t.propertyId }));
    expect(list.rows.map((r) => r.amountPaise)).toEqual([80000n, 420050n]);
    expect(list.totalPaise).toBe(500050n);
    expect(await sumExpenses(db, owner, "2027-01-01", "2027-01-31")).toBeGreaterThanOrEqual(500050n);

    await expect(createExpense(db, owner, createExpenseSchema.parse({ propertyId: t.propertyId, category: "other", amount: "10", expenseDate: "2027-02-01" }), { today: TODAY })).rejects.toThrow(/future/);
    await expect(db.update(expenses).set({ amountPaise: 1n }).where(eq(expenses.id, expenseId))).rejects.toMatchObject({ cause: expect.objectContaining({ message: expect.stringMatching(/void/i) }) });
    await expect(db.delete(expenses).where(eq(expenses.id, expenseId))).rejects.toThrow();

    await voidExpense(db, owner, { expenseId, reason: "Entered twice" });
    await expect(voidExpense(db, owner, { expenseId, reason: "Again" })).rejects.toBeInstanceOf(DomainError);
    expect((await listExpenses(db, owner, listExpensesQuerySchema.parse({ propertyId: t.propertyId }))).totalPaise).toBe(420050n);
    expect((await listExpenses(db, owner, listExpensesQuerySchema.parse({ propertyId: t.propertyId, showVoid: "1" }))).rows).toHaveLength(2);
  });

  it("property managers record and see expenses for assigned properties only; can't void", async () => {
    const t = await activeTenancy(owner);
    const input = createExpenseSchema.parse({ propertyId: t.propertyId, category: "cleaning", amount: "300", expenseDate: TODAY });
    await expect(createExpense(db, manager, input, { today: TODAY })).rejects.toBeInstanceOf(AccessDeniedError);
    await setPropertyAssignments(db, owner, t.propertyId, [manager.memberId]);
    const { expenseId } = await createExpense(db, manager, input, { today: TODAY });
    await expect(voidExpense(db, manager, { expenseId, reason: "mistake" })).rejects.toBeInstanceOf(AccessDeniedError);
  });
});

describe("notifications", () => {
  it("payment receipts reach portal renters in-app and by email", async () => {
    const t = await activeTenancy(owner);
    const me = await portalRenter(owner, t.renterId, t.phone);
    await updateMyContact(db, me, portalContactSchema.parse({ email: "renter@example.in", communicationPreference: "whatsapp" }));
    await pay(owner, t.tenancyId, "7500");
    const inbox = await listRenterInbox(db, me);
    expect(inbox[0]).toMatchObject({ kind: "payment_received", title: "Payment received: ₹7,500" });
    const [email] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.tenancyId, t.tenancyId), eq(notifications.channel, "email"), eq(notifications.kind, "payment_received")));
    expect(email).toMatchObject({ status: "sent", toAddress: "renter@example.in", provider: "console", attempts: 1 });
    expect(email!.body).toContain("/portal/receipts/");
  });

  it("daily reminders follow the schedule and never repeat for the same day", async () => {
    const t = await activeTenancy(owner);
    const me = await portalRenter(owner, t.renterId, t.phone);
    // Jan invoice due 2027-01-05; overdue reminders 7, 14, 21 days later.
    for (const [day, expected] of [
      ["2027-01-12", 1],
      ["2027-01-12", 0],
      ["2027-01-13", 0],
      ["2027-01-19", 1],
    ] as const) {
      const before = await countRenterUnread(db, me);
      await runReminders(db, { today: day, organizationId: owner.organizationId });
      expect((await countRenterUnread(db, me)) - before, day).toBe(expected);
    }
    expect((await listRenterInbox(db, me))[0]).toMatchObject({ kind: "rent_overdue" });
    const log = await listNotificationLog(db, owner, { view: "all", page: 1 });
    expect(log.rows.some((r) => r.kind === "rent_overdue" && r.renterName === "Sunita Devi")).toBe(true);
  });

  it("manual reminder: once a day per invoice, and only for property managers' own properties", async () => {
    const t = await activeTenancy(owner);
    await portalRenter(owner, t.renterId, t.phone);
    const inv = (await listInvoices(db, owner, { view: "unpaid", q: undefined, page: 1 }, { today: TODAY, tenancyId: t.tenancyId })).rows[0]!;
    expect((await sendManualReminder(db, owner, inv.id, { today: TODAY })).inApp).toBe(1);
    await expect(sendManualReminder(db, owner, inv.id, { today: TODAY })).rejects.toThrow(/already sent today/);
    expect((await sendManualReminder(db, owner, inv.id, { today: "2027-01-16" })).inApp).toBe(1);
    await expect(sendManualReminder(db, manager, inv.id, { today: TODAY })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(sendManualReminder(db, otherOwner, inv.id, { today: TODAY })).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("notification history can't be rewritten or deleted", async () => {
    const [n] = await db.select().from(notifications).limit(1);
    await expect(db.update(notifications).set({ body: "changed" }).where(eq(notifications.id, n!.id))).rejects.toThrow();
    await expect(db.delete(notifications).where(eq(notifications.id, n!.id))).rejects.toThrow();
  });
});
