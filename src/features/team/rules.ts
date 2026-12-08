import type { OrgRole } from "@/server/permissions/roles";

/**
 * Pure membership-management rules (unit-tested). Returns an error message
 * for the user, or null when the action is allowed.
 */
export type MemberAction = "change_role" | "suspend" | "reactivate" | "remove";

export function canAssignRole(actorRole: OrgRole, newRole: OrgRole): boolean {
  if (actorRole === "owner") return true;
  if (actorRole === "admin") return newRole !== "owner";
  return false;
}

export function checkMemberAction(args: {
  actor: { memberId: string; role: OrgRole };
  target: { memberId: string; role: OrgRole; status: string };
  action: MemberAction;
  newRole?: OrgRole;
  activeOwnerCount: number;
}): string | null {
  const { actor, target, action, newRole, activeOwnerCount } = args;
  if (actor.role !== "owner" && actor.role !== "admin") return "Only owners and admins can manage the team.";
  if (actor.memberId === target.memberId) return "You can't change your own membership. Ask another owner or admin.";
  if (target.role === "owner" && actor.role !== "owner") return "Only an owner can change another owner.";
  if (target.status === "removed" && action !== "remove") return "This person has been removed. Invite them again instead.";
  if (action === "change_role") {
    if (!newRole) return "Choose a role.";
    if (!canAssignRole(actor.role, newRole)) return "Only an owner can make someone an owner.";
  }
  const losesOwner =
    target.role === "owner" &&
    target.status === "active" &&
    (action === "suspend" || action === "remove" || (action === "change_role" && newRole !== "owner"));
  if (losesOwner && activeOwnerCount <= 1) return "An organization must always have at least one active owner.";
  if (action === "reactivate" && target.status !== "suspended") return "Only suspended members can be reactivated.";
  if (action === "suspend" && target.status !== "active") return "Only active members can be suspended.";
  return null;
}
