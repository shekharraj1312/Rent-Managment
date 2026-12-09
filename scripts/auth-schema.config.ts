/**
 * Used ONLY by `pnpm auth:generate` to (re)generate src/db/schema/auth.ts with
 * the official Better Auth CLI. It must enable the same schema-affecting
 * options as src/server/auth/auth.ts (plugins, additional fields, id
 * generation, rate-limit storage). It is never imported by the app.
 */
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin } from "better-auth/plugins/admin";
import { organization } from "better-auth/plugins/organization";
import { phoneNumber } from "better-auth/plugins/phone-number";
import { drizzle } from "drizzle-orm/node-postgres";

export const auth = betterAuth({
  database: drizzleAdapter(drizzle(process.env.DATABASE_URL ?? "postgres://x@localhost/x"), { provider: "pg" }),
  advanced: { database: { generateId: "uuid" } },
  emailAndPassword: { enabled: true },
  rateLimit: { enabled: true, storage: "database" },
  plugins: [
    phoneNumber({ sendOTP: async () => {} }),
    organization({
      schema: {
        member: {
          additionalFields: { status: { type: "string", required: false, defaultValue: "active", input: false } },
        },
      },
    }),
    admin(),
  ],
});
