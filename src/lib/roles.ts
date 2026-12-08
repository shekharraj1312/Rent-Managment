/**
 * Client-safe role names and labels. Permissions themselves live only in
 * src/server/permissions/roles.ts, which re-exports these.
 */
export const ORG_ROLES = ["owner", "admin", "property_manager", "accountant"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const ROLE_LABELS: Record<OrgRole, string> = {
  owner: "Owner",
  admin: "Admin",
  property_manager: "Property manager",
  accountant: "Accountant",
};
