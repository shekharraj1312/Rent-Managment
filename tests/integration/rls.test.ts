import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { closeDb, db } from "@/server/db";
import { orgTx } from "@/server/db/org-tx";
import { properties } from "@/db/schema";
import type { OrgContext } from "@/server/permissions/context";
import { createProperty } from "@/features/properties/service";
import {
  createTestOrganization,
  createTestUser,
  orgContext,
  propertyInput,
} from "../support/factories";

vi.spyOn(console, "info").mockImplementation(() => {});
let a: OrgContext, b: OrgContext, propA: string, propB: string;

// Tables that hold organization_id but belong to Better Auth (ADR-043).
const NOT_RLS = new Set(["member", "invitation"]);

beforeAll(async () => {
  const ua = await createTestUser("RLS A");
  a = await orgContext(ua.id, await createTestOrganization(ua.id, "RLS A"));
  const ub = await createTestUser("RLS B");
  b = await orgContext(ub.id, await createTestOrganization(ub.id, "RLS B"));
  propA = (await createProperty(db, a, propertyInput())).propertyId;
  propB = (await createProperty(db, b, propertyInput())).propertyId;
});
afterAll(() => closeDb());

/** The Postgres error behind a failed query (drizzle wraps it in `cause`). */
async function pgError(
  p: Promise<unknown>,
): Promise<{ code?: string; message?: string }> {
  try {
    await p;
  } catch (e) {
    const err = e as { cause?: { code?: string; message?: string } };
    return err.cause ?? (e as { code?: string; message?: string });
  }
  throw new Error("expected the query to fail");
}
// 42501 = insufficient_privilege, raised for a row-level security violation.
const RLS_VIOLATION = {
  code: "42501",
  message: expect.stringMatching(/row-level security/),
};

describe("row-level security (defence in depth)", () => {
  it("every RentEase table with organization_id has a forced policy", async () => {
    const res = await db.execute<{
      table_name: string;
      rls: boolean;
      forced: boolean;
      policies: number;
    }>(sql`
      select c.table_name, cl.relrowsecurity as rls, cl.relforcerowsecurity as forced,
             (select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = c.table_name) as policies
      from information_schema.columns c
      join pg_class cl on cl.relname = c.table_name and cl.relkind = 'r'
      join pg_namespace n on n.oid = cl.relnamespace and n.nspname = 'public'
      where c.table_schema = 'public' and c.column_name = 'organization_id'`);
    const missing = res.rows.filter(
      (r) =>
        !NOT_RLS.has(r.table_name) && !(r.rls && r.forced && r.policies > 0),
    );
    expect(missing.map((r) => r.table_name)).toEqual([]);
    expect(res.rows.length).toBeGreaterThan(20);
  });

  it("the app's database role cannot bypass RLS", async () => {
    const res = await db.execute<{ rolsuper: boolean; rolbypassrls: boolean }>(
      sql`select rolsuper, rolbypassrls from pg_roles where rolname = current_user`,
    );
    expect(res.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it("inside an org transaction another organization's rows are invisible", async () => {
    const seen = await orgTx(db, a, (tx) =>
      tx.select({ id: properties.id }).from(properties),
    );
    const ids = seen.map((r) => r.id);
    expect(ids).toContain(propA);
    expect(ids).not.toContain(propB);
    const res = await orgTx(db, a, (tx) =>
      tx.execute(
        sql`select count(*)::int as n from properties where organization_id = ${b.organizationId}`,
      ),
    );
    expect(res.rows[0]).toEqual({ n: 0 });
  });

  it("refuses writes into, or updates of, another organization's rows", async () => {
    expect(
      await pgError(
        orgTx(db, a, (tx) =>
          tx.execute(sql`insert into properties (id, organization_id, name, type, address_line1, city, state, pin_code)
          values (gen_random_uuid(), ${b.organizationId}, 'Planted', 'apartment_building', 'x', 'Darbhanga', 'Bihar', '846004')`),
        ),
      ),
    ).toMatchObject(RLS_VIOLATION);
    const moved = await orgTx(db, a, (tx) =>
      tx.execute(
        sql`update properties set name = 'hijacked' where id = ${propB}`,
      ),
    );
    expect(moved.rowCount).toBe(0);
    expect(
      await pgError(
        orgTx(db, a, (tx) =>
          tx.execute(
            sql`update properties set organization_id = ${b.organizationId} where id = ${propA}`,
          ),
        ),
      ),
    ).toMatchObject(RLS_VIOLATION);
  });

  it("the setting does not leak beyond the transaction", async () => {
    await orgTx(db, a, async () => undefined);
    const res = await db.execute<{ v: string | null }>(
      sql`select nullif(current_setting('app.organization_id', true), '') as v`,
    );
    expect(res.rows[0].v).toBeNull();
    const all = await db.select({ id: properties.id }).from(properties);
    expect(all.map((r) => r.id)).toEqual(
      expect.arrayContaining([propA, propB]),
    );
  });
});
