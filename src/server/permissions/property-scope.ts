import "server-only";
import { sql, type SQL, type AnyColumn } from "drizzle-orm";
import type { OrgContext } from "./context";

/**
 * Property managers work only on properties explicitly assigned to them
 * (manifest §3.4, §13.2 #3). Owners, admins and accountants see every
 * property in their organization.
 */
export function isPropertyScoped(ctx: OrgContext): boolean {
  return ctx.role === "property_manager";
}

/**
 * SQL condition restricting `propertyIdColumn` to the caller's assigned
 * properties, or undefined when the caller is not property-scoped.
 * Always combine with the organization_id condition — never instead of it.
 */
export function propertyScopeCondition(ctx: OrgContext, propertyIdColumn: AnyColumn): SQL | undefined {
  if (!isPropertyScoped(ctx)) return undefined;
  return sql`exists (select 1 from property_assignments pa where pa.property_id = ${propertyIdColumn} and pa.member_id = ${ctx.memberId} and pa.organization_id = ${ctx.organizationId})`;
}
