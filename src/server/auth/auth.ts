import "server-only";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { admin } from "better-auth/plugins/admin";
import { organization } from "better-auth/plugins/organization";
import { phoneNumber } from "better-auth/plugins/phone-number";
import { db } from "@/server/db";
import * as schema from "@/db/schema";
import { env } from "@/server/env";
import { getOtpSender } from "@/server/integrations/otp";
import { getEmailProvider } from "@/server/integrations/email";
import { normalizeIndianMobile } from "@/lib/phone";
import { ac, roles } from "@/server/permissions/roles";
import { checkAndRecordOtpSend } from "./otp-throttle";
import { placeholderEmailFor } from "./placeholder";

const e = env();

const ADMIN_PLUGIN_PATHS = [
  "set-role", "get-user", "create-user", "update-user", "list-users", "list-user-sessions",
  "unban-user", "ban-user", "impersonate-user", "stop-impersonating", "revoke-user-session",
  "revoke-user-sessions", "remove-user", "set-user-password", "has-permission",
].map((p) => `/admin/${p}`);

export const auth = betterAuth({
  appName: "RentEase",
  secret: e.BETTER_AUTH_SECRET,
  baseURL: e.BETTER_AUTH_URL,
  database: drizzleAdapter(db, { provider: "pg", schema, usePlural: false }),
  advanced: {
    database: { generateId: "uuid" },
    useSecureCookies: e.BETTER_AUTH_URL.startsWith("https://"),
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30, // 30 days
    updateAge: 60 * 60 * 24, // rotate expiry daily on use
    freshAge: 60 * 15, // sensitive actions need a session < 15 min old
  },
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    minPasswordLength: 8,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await getEmailProvider().send({
        to: user.email,
        subject: "Reset your RentEase password",
        text: `Use this link to reset your password. It expires soon.\n\n${url}\n\nIf you did not ask for this, ignore this email.`,
      });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      await getEmailProvider().send({
        to: user.email,
        subject: "Verify your email for RentEase",
        text: `Confirm your email address:\n\n${url}`,
      });
    },
  },
  /**
   * Organization mutations go through our own domain services so they are
   * transactional, audited and status-aware. Only read/set-active endpoints
   * stay open on the HTTP surface. Revisit when invitations land (M2).
   */
  disabledPaths: [
    "/organization/create",
    "/organization/update",
    "/organization/delete",
    "/organization/invite-member",
    "/organization/accept-invitation",
    "/organization/reject-invitation",
    "/organization/cancel-invitation",
    "/organization/add-member",
    "/organization/remove-member",
    "/organization/update-member-role",
    "/organization/leave",
    "/organization/create-role",
    "/organization/update-role",
    "/organization/delete-role",
    // Platform administration runs through src/features/admin (audited,
    // reason-coded). The plugin is kept only for user.role and ban checks at
    // sign-in; none of its HTTP endpoints, and no impersonation, are exposed
    // (ADR-045, manifest §5.13).
    ...ADMIN_PLUGIN_PATHS,
  ],
  rateLimit: {
    enabled: true,
    storage: "database",
    window: 60,
    max: 100,
    customRules: {
      // Per-IP ceilings; per-number limits live in otp-throttle.ts.
      "/phone-number/send-otp": { window: 60 * 10, max: 30 },
      "/phone-number/verify": { window: 60 * 10, max: 60 },
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 60 * 10, max: 5 },
      "/request-password-reset": { window: 60 * 10, max: 3 },
    },
  },
  plugins: [
    phoneNumber({
      otpLength: 6,
      expiresIn: 300,
      allowedAttempts: 3,
      phoneNumberValidator: (value) => normalizeIndianMobile(value) === value,
      sendOTP: async ({ phoneNumber: to, code }) => {
        // Per-number throttle (cost + abuse). Per-IP limits stay loose because
        // many Indian mobile users share carrier-grade NAT IPs.
        const throttle = await checkAndRecordOtpSend(db, { phoneE164: to, secret: e.BETTER_AUTH_SECRET });
        if (!throttle.allowed) {
          throw new APIError("TOO_MANY_REQUESTS", {
            message: `Please wait ${throttle.retryAfterSeconds} seconds before requesting another code.`,
          });
        }
        await getOtpSender().send({ phoneNumber: to, code });
      },
      // Phone-first users get an account on first successful verification.
      // Better Auth requires an email; we use a non-routable placeholder that is
      // never emailed (see isPlaceholderEmail).
      signUpOnVerification: {
        getTempEmail: (p) => placeholderEmailFor(p),
        getTempName: () => "",
      },
    }),
    organization({
      ac,
      roles,
      creatorRole: "owner",
      // Organizations are created only through our service (atomic with settings + audit).
      allowUserToCreateOrganization: false,
      invitationExpiresIn: 60 * 60 * 24 * 7,
      cancelPendingInvitationsOnReInvite: true,
      schema: {
        member: {
          additionalFields: {
            // invited | active | suspended | removed — enforced by requireOrgContext.
            status: { type: "string", required: false, defaultValue: "active", input: false },
          },
        },
      },
    }),
    admin({
      defaultRole: "user",
      bannedUserMessage: "This account has been suspended. Contact RentEase support.",
    }),
    nextCookies(), // must stay last
  ],
});

export type Auth = typeof auth;

export { isPlaceholderEmail } from "./placeholder";
