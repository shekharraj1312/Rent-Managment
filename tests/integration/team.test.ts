import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, db } from "@/server/db";
import { member, memberInvitations } from "@/db/schema";
import { DomainError } from "@/server/actions";
import { AccessDeniedError } from "@/server/permissions/errors";
import { resolveOrgContext, type OrgContext } from "@/server/permissions/context";
import { createInvitationSchema } from "@/features/team/validation";
import {
  acceptInvitation,
  changeMemberRole,
  createInvitation,
  getInvitationPreview,
  listMembers,
  listPendingInvitations,
  regenerateInvitationLink,
  removeMember,
  revokeInvitation,
  setMemberStatus,
} from "@/features/team/service";
import { createProperty, listPropertyAssignments, setPropertyAssignments } from "@/features/properties/service";
import { addMember, createTestOrganization, createTestUser, orgContext, propertyInput, testPhone } from "../support/factories";

let owner: OrgContext;
let orgId: string;

const invite = (contact: string, role = "property_manager") => createInvitationSchema.parse({ contact, role });

beforeAll(async () => {
  const u = await createTestUser("Owner");
  orgId = await createTestOrganization(u.id, "Team Org");
  owner = await orgContext(u.id, orgId);
});

afterAll(async () => {
  await closeDb();
});

describe("invitations", () => {
  it("phone invite: only the matching verified number can accept; the token works once", async () => {
    const phone = testPhone();
    const { token, invitationId } = await createInvitation(db, owner, invite(phone.slice(3)));
    const preview = await getInvitationPreview(db, token);
    expect(preview).toMatchObject({ organizationName: "Team Org", channel: "phone", state: "valid" });
    expect(preview!.maskedContact).not.toContain(phone.slice(5, 10));

    // Stored hashed, never raw.
    const [row] = await db.select().from(memberInvitations).where(eq(memberInvitations.id, invitationId));
    expect(row!.tokenHash).not.toBe(token);

    const stranger = await createTestUser("Stranger", { phoneNumber: testPhone() });
    await expect(acceptInvitation(db, { userId: stranger.id, token })).rejects.toMatchObject({ code: "INVITE_WRONG_ACCOUNT" });

    const invitee = await createTestUser("Manager", { phoneNumber: phone });
    expect(await acceptInvitation(db, { userId: invitee.id, token })).toEqual({ organizationId: orgId });
    const ctx = await resolveOrgContext(db, { userId: invitee.id, organizationId: orgId });
    expect(ctx.role).toBe("property_manager");

    await expect(acceptInvitation(db, { userId: invitee.id, token })).rejects.toMatchObject({ code: "INVITE_USED" });
    expect((await getInvitationPreview(db, token))!.state).toBe("accepted");
  });

  it("email invite requires a verified email", async () => {
    const email = `invitee-${Date.now()}@example.test`;
    const { token } = await createInvitation(db, owner, invite(email, "accountant"));
    const unverified = await createTestUser("Unverified", { email, emailVerified: false });
    await expect(acceptInvitation(db, { userId: unverified.id, token })).rejects.toMatchObject({ code: "INVITE_WRONG_ACCOUNT" });
  });

  it("rejects duplicates and existing members; revoke and regenerate invalidate old links", async () => {
    const phone = testPhone();
    const { token, invitationId } = await createInvitation(db, owner, invite(phone));
    await expect(createInvitation(db, owner, invite(phone))).rejects.toBeInstanceOf(DomainError);

    const { token: fresh } = await regenerateInvitationLink(db, owner, invitationId);
    expect(await getInvitationPreview(db, token)).toBeNull();
    expect((await getInvitationPreview(db, fresh))!.state).toBe("valid");

    await revokeInvitation(db, owner, invitationId);
    const u = await createTestUser("Late", { phoneNumber: testPhone() });
    await expect(acceptInvitation(db, { userId: u.id, token: fresh })).rejects.toMatchObject({ code: "INVITE_REVOKED" }); // checked before contact
    expect((await listPendingInvitations(db, owner)).map((i) => i.id)).not.toContain(invitationId);


    const memberPhone = testPhone();
    const existing = await createTestUser("Existing", { phoneNumber: memberPhone });
    await addMember(orgId, existing.id, "accountant");
    await expect(createInvitation(db, owner, invite(memberPhone))).rejects.toThrow(/already a member/);
  });

  it("rejects expired invitations", async () => {
    const { token, invitationId } = await createInvitation(db, owner, invite(testPhone()));
    await db.update(memberInvitations).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(memberInvitations.id, invitationId));
    const u = await createTestUser();
    await expect(acceptInvitation(db, { userId: u.id, token })).rejects.toMatchObject({ code: "INVITE_EXPIRED" });
  });

  it("only owners can invite owners; property managers cannot invite", async () => {
    const a = await createTestUser("Admin");
    await addMember(orgId, a.id, "admin");
    const admin = await orgContext(a.id, orgId);
    await expect(createInvitation(db, admin, invite(testPhone(), "owner"))).rejects.toBeInstanceOf(DomainError);
    const p = await createTestUser("PM");
    await addMember(orgId, p.id, "property_manager");
    await expect(createInvitation(db, await orgContext(p.id, orgId), invite(testPhone()))).rejects.toBeInstanceOf(AccessDeniedError);
  });
});

describe("member management", () => {
  it("keeps at least one active owner and forbids acting on yourself", async () => {
    const [self] = (await listMembers(db, owner)).filter((m) => m.isSelf);
    await expect(setMemberStatus(db, owner, self!.memberId, "suspended")).rejects.toBeInstanceOf(DomainError);

    const u = await createTestUser("Co-owner");
    const coOwnerId = await addMember(orgId, u.id, "owner");
    const coOwner = await orgContext(u.id, orgId);
    // Two owners: one may demote the other, after which the last owner is protected.
    await changeMemberRole(db, coOwner, self!.memberId, "admin");
    await expect(removeMember(db, await orgContext(owner.userId, orgId), coOwnerId)).rejects.toBeInstanceOf(DomainError);
    await changeMemberRole(db, coOwner, self!.memberId, "owner");
    owner = await orgContext(owner.userId, orgId);
  });

  it("admins cannot change owners", async () => {
    const a = await createTestUser("Admin2");
    await addMember(orgId, a.id, "admin");
    const [self] = (await listMembers(db, owner)).filter((m) => m.isSelf);
    await expect(setMemberStatus(db, await orgContext(a.id, orgId), self!.memberId, "suspended")).rejects.toBeInstanceOf(DomainError);
  });

  it("suspend blocks access; remove clears assignments; leaving property_manager clears assignments", async () => {
    const u = await createTestUser("PM2");
    const memberId = await addMember(orgId, u.id, "property_manager");
    const { propertyId } = await createProperty(db, owner, propertyInput());
    await setPropertyAssignments(db, owner, propertyId, [memberId]);
    expect((await listPropertyAssignments(db, owner, propertyId)).map((a) => a.memberId)).toEqual([memberId]);

    await setMemberStatus(db, owner, memberId, "suspended");
    await expect(orgContext(u.id, orgId)).rejects.toBeInstanceOf(AccessDeniedError);
    await setMemberStatus(db, owner, memberId, "active");

    await changeMemberRole(db, owner, memberId, "accountant");
    expect(await listPropertyAssignments(db, owner, propertyId)).toEqual([]);

    await removeMember(db, owner, memberId);
    const [m] = await db.select().from(member).where(eq(member.id, memberId));
    expect(m!.status).toBe("removed");
    expect((await listMembers(db, owner)).map((x) => x.memberId)).not.toContain(memberId);
  });

  it("only active property managers can be assigned", async () => {
    const u = await createTestUser("Acct");
    const accountantId = await addMember(orgId, u.id, "accountant");
    const { propertyId } = await createProperty(db, owner, propertyInput());
    await expect(setPropertyAssignments(db, owner, propertyId, [accountantId])).rejects.toBeInstanceOf(AccessDeniedError);
  });
});
