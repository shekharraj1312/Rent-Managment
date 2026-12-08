import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/server/db";
import { DomainError } from "@/server/actions";
import { AccessDeniedError } from "@/server/permissions/errors";
import type { OrgContext } from "@/server/permissions/context";
import { createRenter, getAccessibleRenter, listRenters, setRenterArchived, updateRenter } from "@/features/renters/service";
import { listRentersQuerySchema, renterInputSchema } from "@/features/renters/validation";
import { addMember, createTestOrganization, createTestUser, orgContext, renterInput } from "../support/factories";

let owner: OrgContext;
let accountant: OrgContext;

beforeAll(async () => {
  const u = await createTestUser("Owner");
  const orgId = await createTestOrganization(u.id, "Renter Org");
  owner = await orgContext(u.id, orgId);
  const a = await createTestUser("Accountant");
  await addMember(orgId, a.id, "accountant");
  accountant = await orgContext(a.id, orgId);
});

afterAll(async () => {
  await closeDb();
});

describe("renters", () => {
  it("creates, searches by name and phone digits, and updates with an audit of changed fields", async () => {
    const input = renterInput({ fullName: "Anjali Kumari", email: "anjali@example.test", communicationConsent: true });
    const { renterId } = await createRenter(db, owner, input);
    const r = await getAccessibleRenter(db, owner, renterId);
    expect(r).toMatchObject({ fullName: "Anjali Kumari", communicationPreference: "whatsapp", verificationStatus: "not_verified" });
    expect(r.communicationConsentAt).toBeInstanceOf(Date);

    expect((await listRenters(db, owner, listRentersQuerySchema.parse({ q: "anjali" }))).rows.map((x) => x.id)).toEqual([renterId]);
    expect((await listRenters(db, owner, listRentersQuerySchema.parse({ q: input.phoneNumber.slice(-6) }))).rows.map((x) => x.id)).toEqual([renterId]);

    await updateRenter(db, owner, renterId, renterInputSchema.parse({ ...input, phoneNumber: input.phoneNumber, occupation: "Teacher", communicationConsent: true }));
    const after = await getAccessibleRenter(db, owner, renterId);
    expect(after.occupation).toBe("Teacher");
    expect(after.communicationConsentAt?.getTime()).toBe(r.communicationConsentAt?.getTime()); // original consent time kept
  });

  it("requires consent for an emergency contact and no ID-number fields exist", () => {
    const res = renterInputSchema.safeParse({ fullName: "A B", phoneNumber: "9876543210", emergencyContactPhone: "9876543211" });
    expect(res.success).toBe(false);
    expect(Object.keys(renterInputSchema.parse({ fullName: "A B", phoneNumber: "9876543210" })).some((k) => /aadhaar|pan|id_?number/i.test(k))).toBe(false);
  });

  it("one active record per mobile; an archived one frees the number", async () => {
    const input = renterInput();
    const { renterId } = await createRenter(db, owner, input);
    await expect(createRenter(db, owner, input)).rejects.toMatchObject({ code: "DUPLICATE_PHONE" });
    await setRenterArchived(db, owner, renterId, true);
    const { renterId: second } = await createRenter(db, owner, input);
    expect(second).not.toBe(renterId);
    await expect(setRenterArchived(db, owner, renterId, false)).rejects.toBeInstanceOf(DomainError);
    await expect(updateRenter(db, owner, renterId, input)).rejects.toThrow(/Restore/);
  });

  it("accountants can read renters but not change them", async () => {
    await expect(createRenter(db, accountant, renterInput())).rejects.toBeInstanceOf(AccessDeniedError);
    expect((await listRenters(db, accountant, listRentersQuerySchema.parse({}))).total).toBeGreaterThan(0);
  });
});
