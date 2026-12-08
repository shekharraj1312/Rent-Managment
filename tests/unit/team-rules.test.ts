import { describe, expect, it } from "vitest";
import { canAssignRole, checkMemberAction } from "@/features/team/rules";

const owner = { memberId: "o1", role: "owner" as const };
const admin = { memberId: "a1", role: "admin" as const };

describe("canAssignRole", () => {
  it("only owners may grant owner", () => {
    expect(canAssignRole("owner", "owner")).toBe(true);
    expect(canAssignRole("admin", "owner")).toBe(false);
    expect(canAssignRole("admin", "property_manager")).toBe(true);
    expect(canAssignRole("property_manager", "accountant")).toBe(false);
  });
});

describe("checkMemberAction", () => {
  const pm = { memberId: "p1", role: "property_manager" as const, status: "active" };

  it("allows an admin to manage a property manager", () => {
    expect(checkMemberAction({ actor: admin, target: pm, action: "suspend", activeOwnerCount: 1 })).toBeNull();
    expect(checkMemberAction({ actor: admin, target: pm, action: "change_role", newRole: "accountant", activeOwnerCount: 1 })).toBeNull();
  });

  it("refuses acting on yourself", () => {
    expect(checkMemberAction({ actor: owner, target: { ...owner, status: "active" }, action: "remove", activeOwnerCount: 2 })).toMatch(/own membership/);
  });

  it("refuses non-managers", () => {
    expect(checkMemberAction({ actor: { memberId: "x", role: "accountant" }, target: pm, action: "remove", activeOwnerCount: 1 })).toMatch(/Only owners and admins/);
  });

  it("admins cannot touch owners or promote to owner", () => {
    const o2 = { memberId: "o2", role: "owner" as const, status: "active" };
    expect(checkMemberAction({ actor: admin, target: o2, action: "suspend", activeOwnerCount: 2 })).toMatch(/Only an owner/);
    expect(checkMemberAction({ actor: admin, target: pm, action: "change_role", newRole: "owner", activeOwnerCount: 1 })).toMatch(/Only an owner/);
  });

  it.each(["suspend", "remove"] as const)("protects the last active owner from %s", (action) => {
    const o2 = { memberId: "o2", role: "owner" as const, status: "active" };
    expect(checkMemberAction({ actor: owner, target: o2, action, activeOwnerCount: 1 })).toMatch(/at least one active owner/);
    expect(checkMemberAction({ actor: owner, target: o2, action, activeOwnerCount: 2 })).toBeNull();
  });

  it("protects the last owner from demotion", () => {
    const o2 = { memberId: "o2", role: "owner" as const, status: "active" };
    expect(checkMemberAction({ actor: owner, target: o2, action: "change_role", newRole: "admin", activeOwnerCount: 1 })).toMatch(/at least one/);
  });

  it("status transitions", () => {
    expect(checkMemberAction({ actor: owner, target: pm, action: "reactivate", activeOwnerCount: 1 })).toMatch(/Only suspended/);
    expect(checkMemberAction({ actor: owner, target: { ...pm, status: "suspended" }, action: "suspend", activeOwnerCount: 1 })).toMatch(/Only active/);
    expect(checkMemberAction({ actor: owner, target: { ...pm, status: "removed" }, action: "reactivate", activeOwnerCount: 1 })).toMatch(/removed/);
  });
});
