import "server-only";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@/db/schema";

/**
 * One pg Pool per server process. Locally this talks to Docker/host Postgres;
 * on Neon it uses the POOLED connection string (see docs/DECISIONS.md ADR-004).
 * Never import this module from client code ("server-only" enforces that).
 */
export type Database = NodePgDatabase<typeof schema>;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type DbOrTx = Database | Transaction;

const globalForDb = globalThis as unknown as { __rentPool?: Pool };

function createPool() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  return new Pool({ connectionString: url, max: 10 });
}

const pool = globalForDb.__rentPool ?? createPool();
if (process.env.NODE_ENV !== "production") globalForDb.__rentPool = pool;

export const db: Database = drizzle(pool, { schema, casing: "snake_case" });

/** For scripts and tests: close the pool so the process can exit. */
export async function closeDb(): Promise<void> {
  await pool.end();
  globalForDb.__rentPool = undefined;
}
