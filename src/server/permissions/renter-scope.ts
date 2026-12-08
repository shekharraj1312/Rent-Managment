import "server-only";
import { sql, type SQL, type AnyColumn } from "drizzle-orm";
import type { OrgContext } from "./context";
import { isPropertyScoped } from "./property-scope";

/**
 * Renters belong to the organization, but a property manager sees only
 * renters on a tenancy in one of their assigned properties, plus renters
 * they added themselves (so they can start a tenancy for a new renter).
 * Combine with the organization condition, never instead of it.
 */
export function renterScopeCondition(ctx: OrgContext, renterIdColumn: AnyColumn, createdByColumn: AnyColumn): SQL | undefined {
  if (!isPropertyScoped(ctx)) return undefined;
  return sql`(${createdByColumn} = ${ctx.userId} or exists (
    select 1 from tenancy_renters tr
    join tenancies t on t.id = tr.tenancy_id and t.organization_id = tr.organization_id
    join property_assignments pa on pa.property_id = t.property_id and pa.organization_id = t.organization_id
    where tr.renter_id = ${renterIdColumn} and tr.organization_id = ${ctx.organizationId} and pa.member_id = ${ctx.memberId}
  ))`;
}
