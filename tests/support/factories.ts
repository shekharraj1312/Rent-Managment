import { member, user } from "@/db/schema";
import { db } from "@/server/db";
import { newId } from "@/lib/ids";
import { createOrganization } from "@/features/organizations/service";

let seq = 0;

export async function createTestUser(name = "Test User") {
  seq += 1;
  const id = newId();
  await db.insert(user).values({
    id,
    name,
    email: `user-${id}@example.test`,
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return { id, name: `${name} ${seq}` };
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
  await db.insert(member).values({ id: newId(), organizationId, userId, role, status, createdAt: new Date() });
}
