import { member, user } from "@/db/schema";
import { db } from "@/server/db";
import { newId } from "@/lib/ids";
import { createOrganization } from "@/features/organizations/service";
import { resolveOrgContext } from "@/server/permissions/context";
import { createPropertySchema, type CreatePropertyData, type CreatePropertyInput } from "@/features/properties/validation";
import { unitInputSchema, type UnitData, type UnitInput } from "@/features/units/validation";
import { renterInputSchema, type RenterData, type RenterInput } from "@/features/renters/validation";
import { createTenancySchema, type CreateTenancyData, type CreateTenancyInput } from "@/features/tenancies/validation";

let seq = 0;

export async function createTestUser(name = "Test User", opts: { phoneNumber?: string; email?: string; emailVerified?: boolean } = {}) {
  seq += 1;
  const id = newId();
  const email = opts.email ?? `user-${id}@example.test`;
  await db.insert(user).values({
    id,
    name,
    email,
    emailVerified: opts.emailVerified ?? true,
    phoneNumber: opts.phoneNumber ?? null,
    phoneNumberVerified: opts.phoneNumber ? true : null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return { id, name: `${name} ${seq}`, email };
}

/** A random valid-looking Indian mobile in E.164 for tests. */
export function testPhone() {
  return `+919${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
}

export async function orgContext(userId: string, organizationId: string) {
  return resolveOrgContext(db, { userId, organizationId });
}

export function propertyInput(overrides: Partial<CreatePropertyInput> = {}): CreatePropertyData {
  return createPropertySchema.parse({
    name: `Property ${newId().slice(-8)}`,
    type: "apartment_building",
    addressLine1: "Near Lalbagh",
    city: "Darbhanga",
    state: "Bihar",
    pinCode: "846004",
    ...overrides,
  });
}

export function unitInput(overrides: Partial<UnitInput> = {}): UnitData {
  return unitInputSchema.parse({ name: `Room ${newId().slice(-6)}`, ...overrides });
}

export async function createTestOrganization(ownerUserId: string, name = "Test Org") {
  const { organizationId } = await createOrganization(db, {
    userId: ownerUserId,
    input: { organizationName: name, ownerName: "Owner Name", city: "Darbhanga", state: "Bihar" },
  });
  return organizationId;
}

export async function addMember(
  organizationId: string,
  userId: string,
  role: string,
  status: "invited" | "active" | "suspended" | "removed" = "active",
) {
  const id = newId();
  await db.insert(member).values({ id, organizationId, userId, role, status, createdAt: new Date() });
  return id;
}

export function renterInput(overrides: Partial<RenterInput> = {}): RenterData {
  return renterInputSchema.parse({ fullName: "Sunita Devi", phoneNumber: testPhone().slice(3), ...overrides });
}

/** Valid create-tenancy input: a new renter, rent ₹7,500, calendar months, due on the 5th. */
export function tenancyInput(unitId: string, overrides: Partial<CreateTenancyInput> = {}): CreateTenancyData {
  return createTenancySchema.parse({
    unitId,
    startDate: "2027-01-01",
    rent: "7500",
    dueDay: "5",
    graceDays: "3",
    noticePeriodDays: "30",
    renterMode: "new",
    newRenterName: "Sunita Devi",
    newRenterPhone: testPhone().slice(3),
    ...overrides,
  });
}
