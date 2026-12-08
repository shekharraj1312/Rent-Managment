import "server-only";
import { and, count, eq, inArray } from "drizzle-orm";
import { tenancies } from "@/db/schema";
import type { DbOrTx } from "@/server/db";
import { HOLDING_STATUSES } from "./status";

/**
 * Guards for manual unit and property changes: a unit held by a current or
 * upcoming tenancy can't be marked vacant, under maintenance or inactive,
 * and its property can't be archived. (Separate module to avoid an import
 * cycle between the units and tenancies services.)
 */
export async function unitHasHoldingTenancy(dbx: DbOrTx, organizationId: string, unitId: string) {
  const [r] = await dbx
    .select({ n: count() })
    .from(tenancies)
    .where(and(eq(tenancies.organizationId, organizationId), eq(tenancies.unitId, unitId), inArray(tenancies.status, [...HOLDING_STATUSES])));
  return (r?.n ?? 0) > 0;
}

export async function propertyHasHoldingTenancy(dbx: DbOrTx, organizationId: string, propertyId: string) {
  const [r] = await dbx
    .select({ n: count() })
    .from(tenancies)
    .where(and(eq(tenancies.organizationId, organizationId), eq(tenancies.propertyId, propertyId), inArray(tenancies.status, [...HOLDING_STATUSES])));
  return (r?.n ?? 0) > 0;
}
