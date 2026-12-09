import "server-only";
import { z } from "zod";

/**
 * Server-side environment, validated once at first use.
 * Fails with a clear message (never the secret values) when misconfigured.
 */
const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    /** Deployment environment. NODE_ENV is "production" for every `next build`, so it cannot tell staging from prod. */
    APP_ENV: z.enum(["development", "test", "staging", "production"]).default("development"),
    DATABASE_URL: z.string().url(),
    BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
    BETTER_AUTH_URL: z.string().url(),
    OTP_PROVIDER: z.enum(["console", "whatsapp"]).default("console"),
    WHATSAPP_ACCESS_TOKEN: z.string().optional(),
    WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
    WHATSAPP_OTP_TEMPLATE_NAME: z.string().optional(),
    WHATSAPP_OTP_TEMPLATE_LANGUAGE: z.string().default("en"),
    EMAIL_PROVIDER: z.enum(["console", "resend"]).default("console"),
    RESEND_API_KEY: z.string().optional(),
    EMAIL_FROM: z.string().default("RentEase <no-reply@example.com>"),
    /** Inngest reads these itself; listed so a deployment without them fails loudly. */
    INNGEST_EVENT_KEY: z.string().optional(),
    INNGEST_SIGNING_KEY: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.APP_ENV === "production" || env.APP_ENV === "staging") {
      if (env.OTP_PROVIDER === "console")
        ctx.addIssue({ code: "custom", path: ["OTP_PROVIDER"], message: "console OTP provider is not allowed in staging/production" });
      if (env.EMAIL_PROVIDER === "console")
        ctx.addIssue({ code: "custom", path: ["EMAIL_PROVIDER"], message: "console email provider is not allowed in staging/production" });
      if (!env.INNGEST_SIGNING_KEY) ctx.addIssue({ code: "custom", path: ["INNGEST_SIGNING_KEY"], message: "required in staging/production (daily billing job)" });
    }
    if (env.OTP_PROVIDER === "whatsapp") {
      for (const key of ["WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_OTP_TEMPLATE_NAME"] as const) {
        if (!env[key]) ctx.addIssue({ code: "custom", path: [key], message: "required when OTP_PROVIDER=whatsapp" });
      }
    }
    if (env.EMAIL_PROVIDER === "resend" && !env.RESEND_API_KEY)
      ctx.addIssue({ code: "custom", path: ["RESEND_API_KEY"], message: "required when EMAIL_PROVIDER=resend" });
  });

export type ServerEnv = z.infer<typeof schema>;

let cached: ServerEnv | undefined;

export function isDevelopmentLike(): boolean {
  const appEnv = process.env.APP_ENV ?? "development";
  return appEnv === "development" || appEnv === "test";
}

export function env(): ServerEnv {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid server environment configuration:\n${problems}`);
  }
  cached = parsed.data;
  return cached;
}
