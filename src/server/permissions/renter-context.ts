import "server-only";
import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { organization, renterUserLinks, renters } from "@/db/schema";
import type { DbOrTx } from "@/server/db";
import { AccessDeniedError } from "./errors";

/**
 * A signed-in renter (APPROACH §5). Renters are never organization members:
 * their only access is through live renter_user_links rows, and only to
 * tenancies those renter records are on.
 */
export interface RenterContext {
  readonly userId: string;
  readonly links: readonly { organizationId: string; organizationName: string; renterId: string; renterName: string }[];
}

/** Statuses a renter may see. Drafts and cancelled entries stay landlord-only. */
export const PORTAL_TENANCY_STATUSES = ["scheduled", "active", "notice_given", "moved_out", "expired"] as const;

export async function resolveRenterContext(dbx: DbOrTx, userId: string): Promise<RenterContext | null> {
  const links = await dbx
    .select({ organizationId: renterUserLinks.organizationId, organizationName: organization.name, renterId: renterUserLinks.renterId, renterName: renters.fullName })
    .from(renterUserLinks)
    .innerJoin(renters, and(eq(renters.id, renterUserLinks.renterId), eq(renters.organizationId, renterUserLinks.organizationId)))
    .innerJoin(organization, eq(organization.id, renterUserLinks.organizationId))
    .where(and(eq(renterUserLinks.userId, userId), isNull(renterUserLinks.revokedAt)));
  return links.length ? { userId, links } : null;
}

export function requireRenterLinks(ctx: RenterContext | null): RenterContext {
  if (!ctx || ctx.links.length === 0) throw new AccessDeniedError("not_a_renter");
  return ctx;
}

/** (organization_id, renter_id) pairs as a SQL VALUES list. */
function linkPairs(ctx: RenterContext): SQL {
  return sql.join(
    ctx.links.map((l) => sql`(${l.organizationId}::uuid, ${l.renterId}::uuid)`),
    sql`, `,
  );
}

/**
 * True when the tenancy (given its id and organization columns) is one this
 * renter is on and may see. Every portal query is filtered by this.
 */
export function renterTenancyCondition(ctx: RenterContext, tenancyId: AnyPgColumn | SQL, organizationId: AnyPgColumn | SQL): SQL {
  if (ctx.links.length === 0) return sql`false`;
  return sql`exists (
    select 1 from tenancy_renters tr
    join tenancies tt on tt.id = tr.tenancy_id and tt.organization_id = tr.organization_id
    where tr.tenancy_id = ${tenancyId} and tr.organization_id = ${organizationId}
      and (tr.organization_id, tr.renter_id) in (${linkPairs(ctx)})
      and tt.status in ('scheduled','active','notice_given','moved_out','expired'))`;
}

/** The renter record of this user in a given organization, or throws. */
export function linkFor(ctx: RenterContext, organizationId: string) {
  const link = ctx.links.find((l) => l.organizationId === organizationId);
  if (!link) throw new AccessDeniedError("not_linked");
  return link;
}
