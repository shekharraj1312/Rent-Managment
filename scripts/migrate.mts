/**
 * Applies checked-in migrations. Controlled deployment step — never run
 * automatically on app start. Usage: pnpm db:migrate [--test]
 */
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

config({ path: ".env.local" });
config();

const useTest = process.argv.includes("--test");
const url = useTest ? process.env.DATABASE_URL_TEST : (process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL);
if (!url) {
  console.error(useTest ? "DATABASE_URL_TEST is not set" : "DATABASE_URL_DIRECT / DATABASE_URL is not set");
  process.exit(1);
}

const pool = new Pool({ connectionString: url, max: 1 });
try {
  await migrate(drizzle(pool), { migrationsFolder: "src/db/migrations" });
  console.log(`Migrations applied (${useTest ? "test" : "main"} database).`);
} finally {
  await pool.end();
}
