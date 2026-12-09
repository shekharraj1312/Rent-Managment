import "server-only";
import { and, eq } from "drizzle-orm";
import { member, organization, organizationSettings } from "@/db/schema";
import type { DbOrTx } from "@/server/db";
import { AccessDeniedError } from "./errors";
import { isOrgRole, roleHasPermission, type OrgRole, type Permission } from "./roles";

/**
 * The only object domain services accept for organization-scoped work.
 * organizationId always comes from the server-side session + membership row,
 * never from request input.
 */
export interface OrgContext {
  readonly userId: string;
  readonly organizationId: string;
  readonly organizationName: string;
  readonly memberId: string;
  readonly role: OrgRole;
}

/**
 * Pure DB resolution (no request/session access) so it can be tested directly.
 * Verifies an ACTIVE membership and, optionally, a permission.
 */
export async function resolveOrgContext(
  dbx: DbOrTx,
  input: { userId: string; organizationId: string },
  permission?: Permission,
): Promise<OrgContext> {
  const [row] = await dbx
    .select({
      memberId: member.id,
      role: member.role,
      status: member.status,
      organizationName: organization.name,
      suspendedAt: organizationSettings.suspendedAt,
    })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .leftJoin(organizationSettings, eq(organizationSettings.organizationId, member.organizationId))
    .where(and(eq(member.userId, input.userId), eq(member.organizationId, input.organizationId)))
    .limit(1);

  if (!row) throw new AccessDeniedError("not_a_member");
  if (row.status !== "active") throw new AccessDeniedError(`membership_${row.status ?? "unknown"}`);
  if (!isOrgRole(row.role)) throw new AccessDeniedError("unknown_role");
  // A platform admin suspended this organization (ADR-045): nobody works in it until reactivated.
  if (row.suspendedAt) throw new AccessDeniedError("organization_suspended");

  const ctx: OrgContext = {
    userId: input.userId,
    organizationId: input.organizationId,
    organizationName: row.organizationName,
    memberId: row.memberId,
    role: row.role,
  };
  if (permission) requirePermission(ctx, permission);
  return ctx;
}

export function requirePermission(ctx: OrgContext, permission: Permission): void {
  if (!roleHasPermission(ctx.role, permission)) throw new AccessDeniedError("missing_permission");
}

export function can(ctx: OrgContext, permission: Permission): boolean {
  return roleHasPermission(ctx.role, permission);
}
