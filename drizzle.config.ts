import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

config({ path: ".env.local" });

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema/index.ts",
  out: "./src/db/migrations",
  casing: "snake_case",
  dbCredentials: {
    // Migrations use the DIRECT (non-pooled) connection.
    url: process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL!,
  },
  strict: true,
  verbose: true,
});
