import "server-only";
import { sql } from "drizzle-orm";
import type { OrgContext } from "@/server/permissions/context";
import type { DbOrTx, Transaction } from "./index";

/**
 * Runs `fn` in a transaction that declares the caller's organization to
 * Postgres. Row-level security (migration 0010, ADR-043) then hides every
 * other organization's rows and refuses writes into them, as a second line
 * of defence behind the application's own organizationId filters.
 * The setting is transaction-local, so pooled connections never leak it.
 */
export async function orgTx<T>(
  dbx: DbOrTx,
  ctx: Pick<OrgContext, "organizationId">,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return dbx.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.organization_id', ${ctx.organizationId}, true)`);
    return fn(tx);
  });
}
