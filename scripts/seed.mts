/**
 * Development-only demo data (manifest §14). Refuses to run when APP_ENV is
 * staging or production. Creates one organization marked as demo, with an
 * owner and a property manager, three properties, renters, active, vacant,
 * upcoming and past tenancies, paid, part-paid and overdue invoices, cash,
 * bank and UPI payments, deposits, expenses and maintenance requests.
 *   pnpm db:seed
 * Sign in with the console OTP sender using the printed demo numbers.
 * There are no passwords. Run it once per database; it stops if the demo
 * organization already exists.
 */
import { randomUUID } from "node:crypto";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const appEnv = process.env.APP_ENV ?? "development";
if (appEnv === "staging" || appEnv === "production" || process.env.NODE_ENV === "production") {
  console.error(`Refusing to seed demo data: APP_ENV=${appEnv}. Seed data is for development only.`);
  process.exit(1);
}

const { eq } = await import("drizzle-orm");
const schema = await import("../src/db/schema/index");
const { db, closeDb } = await import("../src/server/db/index");
const { newId } = await import("../src/lib/ids");
const { addDays, addMonths, todayIST } = await import("../src/lib/business-dates");
const { resolveOrgContext } = await import("../src/server/permissions/context");
const { createOrganization } = await import("../src/features/organizations/service");
const { createProperty, setPropertyAssignments } = await import("../src/features/properties/service");
const { createPropertySchema } = await import("../src/features/properties/validation");
const { createUnit } = await import("../src/features/units/service");
const { unitInputSchema } = await import("../src/features/units/validation");
const { createTenancy } = await import("../src/features/tenancies/service");
const { createTenancySchema } = await import("../src/features/tenancies/validation");
const { recordPayment } = await import("../src/features/payments/service");
const { recordPaymentSchema } = await import("../src/features/payments/validation");
const { recordDeposit, moveOut } = await import("../src/features/deposits/service");
const { recordDepositSchema, moveOutSchema } = await import("../src/features/deposits/validation");
const { createExpense } = await import("../src/features/expenses/service");
const { createExpenseSchema } = await import("../src/features/expenses/validation");
const { createTicket, addStaffComment } = await import("../src/features/maintenance/service");
const { createTicketSchema } = await import("../src/features/maintenance/validation");

const ORG_NAME = "Mithila Rentals (Demo)";
const OWNER_PHONE = "+919000000001";
const MANAGER_PHONE = "+919000000002";
const today = todayIST();
const monthStart = `${today.slice(0, 7)}-01`;
const at = (months: number, day = 1) => addDays(addMonths(monthStart, months), day - 1);

async function demoUser(name: string, phoneNumber: string) {
  const [existing] = await db.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.phoneNumber, phoneNumber));
  if (existing) return existing.id;
  const id = newId();
  await db.insert(schema.user).values({
    id,
    name,
    email: `demo-${phoneNumber.slice(1)}@demo.rentease.invalid`,
    emailVerified: false,
    phoneNumber,
    phoneNumberVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return id;
}

try {
  const [dup] = await db.select({ id: schema.organization.id }).from(schema.organization).where(eq(schema.organization.name, ORG_NAME));
  if (dup) {
    console.log(`"${ORG_NAME}" already exists; nothing to do. Use a fresh database to seed again.`);
    process.exit(0);
  }

  const ownerId = await demoUser("Ramesh Jha (Demo owner)", OWNER_PHONE);
  const managerId = await demoUser("Kavita Thakur (Demo manager)", MANAGER_PHONE);
  const { organizationId } = await createOrganization(db, {
    userId: ownerId,
    input: { organizationName: ORG_NAME, ownerName: "Ramesh Jha", city: "Darbhanga", state: "Bihar", contactPhone: OWNER_PHONE },
  });
  await db.update(schema.organizationSettings).set({ isDemo: true }).where(eq(schema.organizationSettings.organizationId, organizationId));
  const managerMemberId = newId();
  await db.insert(schema.member).values({ id: managerMemberId, organizationId, userId: managerId, role: "property_manager", status: "active", createdAt: new Date() });
  const owner = await resolveOrgContext(db, { userId: ownerId, organizationId });

  const property = async (name: string, type: string, address: string, units: string[], rent: string) => {
    const { propertyId } = await createProperty(
      db,
      owner,
      createPropertySchema.parse({ name, type, addressLine1: address, locality: "Darbhanga", city: "Darbhanga", state: "Bihar", pinCode: "846004" }),
    );
    const ids: Record<string, string> = {};
    for (const u of units) ids[u] = (await createUnit(db, owner, propertyId, unitInputSchema.parse({ name: u, expectedRent: rent }))).unitId;
    return { propertyId, units: ids };
  };
  const lalbagh = await property("Lalbagh Residency", "apartment_building", "Near Lalbagh Chowk", ["Flat 101", "Flat 102", "Flat 201", "Flat 202"], "8000");
  const donar = await property("Donar Girls PG", "other_residential", "Donar Chowk, Behind Post Office", ["Room 1", "Room 2", "Room 3"], "4500");
  const shops = await property("Laheriasarai Market Shops", "shop", "Station Road, Laheriasarai", ["Shop A", "Shop B"], "12000");
  await setPropertyAssignments(db, owner, donar.propertyId, [managerMemberId]);

  let phoneSeq = 100;
  const tenancy = async (unitId: string, renter: string, startDate: string, rent: string, opts: { today?: string; deposit?: string; email?: string } = {}) => {
    phoneSeq += 1;
    const res = await createTenancy(
      db,
      owner,
      createTenancySchema.parse({
        unitId,
        startDate,
        rent,
        deposit: opts.deposit ?? "",
        dueDay: "5",
        graceDays: "3",
        noticePeriodDays: "30",
        renterMode: "new",
        newRenterName: renter,
        newRenterPhone: `90000${String(phoneSeq).padStart(5, "0")}`,
        newRenterEmail: opts.email ?? "",
        activate: true,
      }),
      { today: opts.today ?? today },
    );
    return res.tenancyId;
  };
  const pay = (tenancyId: string, amount: string, method: string, paidOn: string, reference = "", t = today) =>
    paidOn <= t
      ? recordPayment(db, owner, recordPaymentSchema.parse({ tenancyId, amount, method, paidOn, reference, idempotencyKey: randomUUID() }), { today: t })
      : null;
  const deposit = (tenancyId: string, amount: string, occurredOn: string, t = today) =>
    recordDeposit(db, owner, recordDepositSchema.parse({ tenancyId, kind: "received", amount, method: "bank_transfer", occurredOn }), { today: t });

  // Fully paid every month by UPI.
  const sunita = await tenancy(lalbagh.units["Flat 101"]!, "Sunita Devi", at(-5), "8000", { deposit: "16000" });
  await deposit(sunita, "16000", at(-5));
  for (let m = -5; m <= 0; m++) await pay(sunita, "8000", "upi", at(m, 4), `UPI ref ${4100 + m}`);

  // Cash, then a part payment this month.
  const rakesh = await tenancy(lalbagh.units["Flat 102"]!, "Rakesh Kumar", at(-3), "7000");
  for (let m = -3; m <= -1; m++) await pay(rakesh, "7000", "cash", at(m, 6));
  await pay(rakesh, "3000", "cash", at(0, 1));

  // Bank transfer once, then overdue.
  const priya = await tenancy(lalbagh.units["Flat 201"]!, "Priya Jha", at(-2), "9500", { deposit: "19000" });
  await deposit(priya, "19000", at(-2));
  await pay(priya, "9500", "bank_transfer", at(-2, 7), "NEFT N123456");

  // Past tenancy: moved out two months ago with the deposit settled, then a new renter.
  const outDate = at(-2, 0);
  const amit = await tenancy(donar.units["Room 1"]!, "Amit Mishra", at(-8), "4500", { today: outDate, deposit: "9000" });
  await deposit(amit, "9000", at(-8), outDate);
  for (let m = -8; m <= -3; m++) await pay(amit, "4500", m % 2 ? "upi" : "cash", at(m, 5), "", outDate);
  await moveOut(
    db,
    owner,
    moveOutSchema.parse({
      tenancyId: amit,
      moveOutDate: outDate,
      handoverComplete: true,
      deductions: [{ description: "Broken window latch", amount: "500" }],
      applyDepositToDues: true,
      refundMethod: "upi",
      refundReference: "Refund UPI 7781",
    }),
    { today: outDate },
  );
  const neha = await tenancy(donar.units["Room 1"]!, "Neha Singh", at(-1), "4800", { email: "neha.demo@example.com" });
  await pay(neha, "4800", "upi", at(-1, 3));

  const pooja = await tenancy(donar.units["Room 2"]!, "Pooja Kumari", at(-1), "4500");
  await pay(pooja, "2000", "cash", at(-1, 10));

  // A shop let from next month (scheduled), and one vacant shop.
  await tenancy(shops.units["Shop A"]!, "Mohan Traders", at(1), "12000", { deposit: "36000" });

  const expense = (propertyId: string, category: string, amount: string, expenseDate: string, payee: string) =>
    createExpense(db, owner, createExpenseSchema.parse({ propertyId, category, amount, expenseDate, payee, method: "cash" }), { today });
  await expense(lalbagh.propertyId, "plumbing", "1800", at(-1, 12), "Shyam Plumbing Works");
  await expense(lalbagh.propertyId, "property_tax", "6500", at(-3, 20), "Darbhanga Municipal Corporation");
  await expense(donar.propertyId, "electrical", "950", at(0, 1), "Local electrician");
  await expense(shops.propertyId, "painting", "4200", at(-2, 15), "Gupta Paints");

  const t1 = await createTicket(db, owner, createTicketSchema.parse({ unitId: lalbagh.units["Flat 201"]!, title: "Kitchen tap leaking", category: "plumbing", priority: "high" }));
  await addStaffComment(db, owner, { ticketId: t1.ticketId, body: "Plumber will visit tomorrow morning.", internal: false });
  await createTicket(db, owner, createTicketSchema.parse({ unitId: donar.units["Room 1"]!, title: "Fan regulator not working", category: "electrical" }));

  console.log(`Seeded "${ORG_NAME}" (marked demo). Sign in with the console OTP:
  owner    ${OWNER_PHONE}
  manager  ${MANAGER_PHONE} (assigned to Donar Girls PG)
3 properties, 9 units, 7 tenancies (5 current, 1 past, 1 upcoming), payments in cash, bank transfer and UPI.`);
} finally {
  await closeDb();
}
