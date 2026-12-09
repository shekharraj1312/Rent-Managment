import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { newId } from "@/lib/ids";
import { organization, user } from "./auth";

const timestamps = {
  createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp({ withTimezone: true }).defaultNow().notNull().$onUpdate(() => new Date()),
};

/** One row per organization. Missing row => defaults (see features/organizations/settings.ts). */
export const organizationSettings = pgTable(
  "organization_settings",
  {
    organizationId: uuid()
      .primaryKey()
      .references(() => organization.id, { onDelete: "restrict" }),
    ownerName: text().notNull(),
    contactPhone: text(),
    contactEmail: text(),
    city: text().notNull(),
    state: text().notNull(),
    preferredLanguage: text().notNull().default("en"),
    timezone: text().notNull().default("Asia/Kolkata"),
    currency: text().notNull().default("INR"),
    financialYearStartMonth: smallint().notNull().default(4),
    isDemo: boolean().notNull().default(false),
    /** Printed on receipts so renters can claim HRA (optional). */
    landlordPan: text(),
    /** Invoices are created this many days before a period starts. */
    invoiceLeadDays: smallint().notNull().default(5),
    /** Rent reminders (APPROACH §9): days before the due date (0 = on the day), then every N days overdue, up to a maximum. */
    remindersEnabled: boolean().notNull().default(true),
    reminderDaysBefore: smallint().array().notNull().default(sql`'{5,1,0}'::smallint[]`),
    overdueReminderEveryDays: smallint().notNull().default(7),
    overdueReminderMax: smallint().notNull().default(3),
    updatedByUserId: uuid().references(() => user.id, { onDelete: "set null" }),
    /** Set by a platform admin (ADR-045): members are locked out until reactivated. Data is kept. */
    suspendedAt: timestamp({ withTimezone: true }),
    suspendedReason: text(),
    ...timestamps,
  },
  (t) => [
    check("organization_settings_suspension_chk", sql`(${t.suspendedAt} is null) = (${t.suspendedReason} is null)`),
    check("organization_settings_fy_month_chk", sql`${t.financialYearStartMonth} between 1 and 12`),
    check("organization_settings_currency_chk", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check("organization_settings_pan_chk", sql`${t.landlordPan} is null or ${t.landlordPan} ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'`),
    check("organization_settings_lead_days_chk", sql`${t.invoiceLeadDays} between 0 and 28`),
    check("organization_settings_reminder_days_chk", sql`cardinality(${t.reminderDaysBefore}) <= 5 and 0 <= all(${t.reminderDaysBefore}) and 15 >= all(${t.reminderDaysBefore})`),
    check("organization_settings_overdue_chk", sql`${t.overdueReminderEveryDays} between 1 and 30 and ${t.overdueReminderMax} between 0 and 10`),
  ],
);

/**
 * Append-only audit trail. UPDATE and DELETE are blocked by a database trigger
 * (see migration 0001_audit_append_only.sql).
 */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    /** Null only for platform-level events (e.g. sign-in). */
    organizationId: uuid().references(() => organization.id, { onDelete: "restrict" }),
    actorUserId: uuid().references(() => user.id, { onDelete: "restrict" }),
    actorType: text({ enum: ["user", "system", "platform_admin"] }).notNull(),
    action: text().notNull(),
    entityType: text().notNull(),
    entityId: text(),
    metadata: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    ipAddress: text(),
    userAgent: text(),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("audit_logs_org_created_idx").on(t.organizationId, t.createdAt.desc()),
    index("audit_logs_org_entity_idx").on(t.organizationId, t.entityType, t.entityId),
  ],
);

/**
 * Per-number OTP send log for throttling (separate from Better Auth's per-IP
 * limits, which would wrongly block many users behind shared mobile-carrier
 * IPs). Stores an HMAC of the number, not the number itself.
 */
export const otpSendAttempts = pgTable(
  "otp_send_attempts",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    phoneHash: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("otp_send_attempts_phone_created_idx").on(t.phoneHash, t.createdAt.desc())],
);

/**
 * One row per background job run (daily billing, reminders), for the platform
 * health page. Platform-level: no organization, no customer data.
 */
export const jobRuns = pgTable(
  "job_runs",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    job: text().notNull(),
    status: text({ enum: ["running", "succeeded", "failed"] }).notNull().default("running"),
    startedAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp({ withTimezone: true }),
    /** Counts only (e.g. invoices created); never names, numbers or amounts per customer. */
    summary: jsonb().$type<Record<string, number | string>>().notNull().default({}),
    error: text(),
  },
  (t) => [index("job_runs_job_started_idx").on(t.job, t.startedAt.desc())],
);

/**
 * Fixed-window counters for app-level rate limits on Server Actions and
 * exports (ADR-046). Keys hold an action name and an internal id (user or
 * organization), never a phone number or email. Old windows are pruned by
 * the daily job.
 */
export const actionRateLimits = pgTable(
  "action_rate_limits",
  {
    key: text().notNull(),
    windowStart: timestamp({ withTimezone: true }).notNull(),
    count: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] }), index("action_rate_limits_window_idx").on(t.windowStart)],
);
