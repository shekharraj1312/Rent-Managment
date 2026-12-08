import { member, user } from "@/db/schema";
import { db } from "@/server/db";
import { newId } from "@/lib/ids";
import { createOrganization } from "@/features/organizations/service";
import { resolveOrgContext } from "@/server/permissions/context";
import { createPropertySchema, type CreatePropertyData, type CreatePropertyInput } from "@/features/properties/validation";
import { unitInputSchema, type UnitData, type UnitInput } from "@/features/units/validation";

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
