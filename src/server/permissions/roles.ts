import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/organization/access";
import { ORG_ROLES, ROLE_LABELS, type OrgRole } from "@/lib/roles";

/**
 * Single source of truth for organization roles and permissions.
 * Registered with Better Auth's organization plugin AND used by our own
 * requirePermission(), so the two can never disagree.
 *
 * Permission strings are "resource:action".
 */
export const statements = {
  ...defaultStatements,
  settings: ["read", "update"],
  audit: ["read"],
  property: ["read", "create", "update", "archive"],
  unit: ["read", "create", "update", "archive"],
  renter: ["read", "create", "update", "archive", "read_documents"],
  tenancy: ["read", "create", "update", "activate", "move_out"],
  invoice: ["read", "create", "void"],
  payment: ["read", "record", "reverse"],
  deposit: ["read", "record"],
  expense: ["read", "create", "update"],
  maintenance: ["read", "create", "update"],
  report: ["read", "export"],
  notification: ["read", "send"],
} as const;

export const ac = createAccessControl(statements);

const allBusiness = {
  property: ["read", "create", "update", "archive"],
  unit: ["read", "create", "update", "archive"],
  renter: ["read", "create", "update", "archive", "read_documents"],
  tenancy: ["read", "create", "update", "activate", "move_out"],
  invoice: ["read", "create", "void"],
  payment: ["read", "record", "reverse"],
  deposit: ["read", "record"],
  expense: ["read", "create", "update"],
  maintenance: ["read", "create", "update"],
  report: ["read", "export"],
  notification: ["read", "send"],
} as const;

export const owner = ac.newRole({
  ...defaultStatements,
  settings: ["read", "update"],
  audit: ["read"],
  ...allBusiness,
});

/** Admin: everything except deleting the organization. Ownership transfer is blocked in our service layer. */
export const admin = ac.newRole({
  organization: ["update"],
  member: ["create", "update", "delete"],
  invitation: ["create", "cancel"],
  team: ["create", "update", "delete"],
  ac: ["read"],
  settings: ["read", "update"],
  audit: ["read"],
  ...allBusiness,
});

/** Property manager: day-to-day operations on ASSIGNED properties (assignment scoping arrives in M2). */
export const property_manager = ac.newRole({
  property: ["read", "update"],
  unit: ["read", "create", "update"],
  renter: ["read", "create", "update"],
  tenancy: ["read", "create", "update", "activate", "move_out"],
  invoice: ["read", "create"],
  payment: ["read", "record"],
  deposit: ["read", "record"],
  expense: ["read", "create"],
  maintenance: ["read", "create", "update"],
  report: ["read"],
  notification: ["read", "send"],
});

/** Accountant: financial data only; no identity documents. */
export const accountant = ac.newRole({
  property: ["read"],
  unit: ["read"],
  renter: ["read"],
  tenancy: ["read"],
  invoice: ["read", "create", "void"],
  payment: ["read", "record", "reverse"],
  deposit: ["read", "record"],
  expense: ["read", "create", "update"],
  report: ["read", "export"],
  notification: ["read", "send"],
});

export const roles = { owner, admin, property_manager, accountant } as const satisfies Record<OrgRole, unknown>;
export { ORG_ROLES, ROLE_LABELS, type OrgRole };

type Statements = typeof statements;
export type Permission = {
  [R in keyof Statements]: `${R & string}:${Statements[R][number]}`;
}[keyof Statements];

export function isOrgRole(value: string): value is OrgRole {
  return (ORG_ROLES as readonly string[]).includes(value);
}

/** True when `role` grants `permission`. Unknown roles grant nothing. */
export function roleHasPermission(role: string, permission: Permission): boolean {
  if (!isOrgRole(role)) return false;
  const [resource, action] = permission.split(":") as [keyof Statements, string];
  const result = roles[role].authorize({ [resource]: [action] } as never);
  return result.success === true;
}

