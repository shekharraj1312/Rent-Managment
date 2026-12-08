import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { newId } from "@/lib/ids";
import { organization, user } from "./auth";
import { properties, propertyUnits } from "./properties";
import {
  billingPeriod,
  communicationPreference,
  firstPeriodRule,
  noticeParty,
  recordStatus,
  renterVerification,
  tenancyStatus,
  termsReason,
} from "./enums";

const audit = {
  createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp({ withTimezone: true }).defaultNow().notNull().$onUpdate(() => new Date()),
  createdByUserId: uuid().references(() => user.id, { onDelete: "restrict" }),
  updatedByUserId: uuid().references(() => user.id, { onDelete: "restrict" }),
};

/**
 * A renter record owned by one organization (manifest §5.4). Not a login:
 * portal access links a user to a renter later (M5). Deliberately no
 * Aadhaar / ID-number columns (manifest §5.4, §12).
 */
export const renters = pgTable(
  "renters",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: uuid()
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    fullName: text().notNull(),
    /** E.164, e.g. +919876543210. */
    phoneNumber: text().notNull(),
    email: text(),
    address: text(),
    occupation: text(),
    occupants: smallint(),
    emergencyContactName: text(),
    emergencyContactPhone: text(),
    /** The renter agreed that this emergency contact may be stored and used. */
    emergencyContactConsent: boolean().notNull().default(false),
    verificationStatus: renterVerification().notNull().default("not_verified"),
    verificationNotes: text(),
    communicationPreference: communicationPreference().notNull().default("whatsapp"),
    /** When the renter agreed to receive rent messages. Null = not recorded. */
    communicationConsentAt: timestamp({ withTimezone: true }),
    notes: text(),
    status: recordStatus().notNull().default("active"),
    archivedAt: timestamp({ withTimezone: true }),
    ...audit,
  },
  (t) => [
    unique("renters_org_id_uq").on(t.organizationId, t.id),
    // One live record per mobile per organization, so the portal claim (M5) is unambiguous.
    uniqueIndex("renters_org_phone_active_uidx").on(t.organizationId, t.phoneNumber).where(sql`${t.status} = 'active'`),
    index("renters_org_name_idx").on(t.organizationId, sql`lower(${t.fullName})`),
    index("renters_org_created_idx").on(t.organizationId, t.createdAt.desc()),
    check("renters_phone_chk", sql`${t.phoneNumber} ~ '^\\+91[6-9][0-9]{9}$'`),
    check("renters_occupants_chk", sql`${t.occupants} is null or ${t.occupants} between 1 and 50`),
    check("renters_emergency_consent_chk", sql`${t.emergencyContactPhone} is null or ${t.emergencyContactConsent}`),
    check("renters_archived_chk", sql`(${t.status} = 'archived') = (${t.archivedAt} is not null)`),
  ],
);

export const tenancies = pgTable(
  "tenancies",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: uuid().notNull(),
    propertyId: uuid().notNull(),
    unitId: uuid().notNull(),
    status: tenancyStatus().notNull().default("draft"),
    startDate: date({ mode: "string" }).notNull(),
    /** Inclusive. Null = periodic (open-ended) tenancy. */
    endDate: date({ mode: "string" }),
    billingPeriod: billingPeriod().notNull().default("calendar_month"),
    firstPeriodRule: firstPeriodRule().notNull().default("prorate"),
    dueDay: smallint().notNull().default(5),
    graceDays: smallint().notNull().default(3),
    noticePeriodDays: smallint().notNull().default(30),
    /** Agreed security deposit in paise. What was actually received is the deposit ledger (M4). */
    depositAgreedPaise: bigint({ mode: "bigint" }).notNull().default(sql`0`),
    currency: text().notNull().default("INR"),
    maintenanceArrangement: text(),
    /** Recorded rule, applied only on confirmation at renewal (APPROACH §7). */
    escalationPercent: numeric({ precision: 5, scale: 2 }),
    escalationEveryMonths: smallint(),
    agreementReference: text(),
    notes: text(),
    activatedAt: timestamp({ withTimezone: true }),
    activatedByUserId: uuid().references(() => user.id, { onDelete: "restrict" }),
    noticeGivenOn: date({ mode: "string" }),
    noticeGivenBy: noticeParty(),
    /** End date before notice was recorded, restored if notice is withdrawn. */
    endDateBeforeNotice: date({ mode: "string" }),
    cancelledAt: timestamp({ withTimezone: true }),
    cancelReason: text(),
    /** Periods starting before this date are not invoiced (tenancy began before RentEase). M4. */
    billingStartsOn: date({ mode: "string" }),
    movedOutOn: date({ mode: "string" }),
    moveOutNotes: text(),
    ...audit,
  },
  (t) => [
    unique("tenancies_org_id_uq").on(t.organizationId, t.id),
    // One FK proves: same organization, unit exists, and the unit belongs to that property.
    foreignKey({
      name: "tenancies_unit_fk",
      columns: [t.organizationId, t.propertyId, t.unitId],
      foreignColumns: [propertyUnits.organizationId, propertyUnits.propertyId, propertyUnits.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "tenancies_property_fk",
      columns: [t.organizationId, t.propertyId],
      foreignColumns: [properties.organizationId, properties.id],
    }).onDelete("restrict"),
    index("tenancies_org_status_idx").on(t.organizationId, t.status),
    index("tenancies_org_unit_idx").on(t.organizationId, t.unitId),
    index("tenancies_org_property_idx").on(t.organizationId, t.propertyId),
    check("tenancies_dates_chk", sql`${t.endDate} is null or ${t.endDate} >= ${t.startDate}`),
    check("tenancies_due_day_chk", sql`${t.dueDay} between 1 and 31`),
    check("tenancies_grace_chk", sql`${t.graceDays} between 0 and 60`),
    check("tenancies_notice_chk", sql`${t.noticePeriodDays} between 0 and 365`),
    check("tenancies_deposit_chk", sql`${t.depositAgreedPaise} >= 0`),
    check("tenancies_escalation_chk", sql`${t.escalationPercent} is null or ${t.escalationPercent} between 0 and 100`),
    check("tenancies_escalation_every_chk", sql`${t.escalationEveryMonths} is null or ${t.escalationEveryMonths} between 1 and 120`),
    check("tenancies_notice_fields_chk", sql`${t.status} <> 'notice_given' or ${t.noticeGivenOn} is not null`),
    check("tenancies_cancel_chk", sql`(${t.status} = 'cancelled') = (${t.cancelledAt} is not null)`),
    check("tenancies_moved_out_chk", sql`(${t.status} = 'moved_out') = (${t.movedOutOn} is not null)`),
    // The no-overlap exclusion constraint is in migration 0005 (drizzle can't express it).
  ],
);

export const tenancyRenters = pgTable(
  "tenancy_renters",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: uuid().notNull(),
    tenancyId: uuid().notNull(),
    renterId: uuid().notNull(),
    isPrimary: boolean().notNull().default(false),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
    createdByUserId: uuid().references(() => user.id, { onDelete: "restrict" }),
  },
  (t) => [
    foreignKey({
      name: "tenancy_renters_tenancy_fk",
      columns: [t.organizationId, t.tenancyId],
      foreignColumns: [tenancies.organizationId, tenancies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "tenancy_renters_renter_fk",
      columns: [t.organizationId, t.renterId],
      foreignColumns: [renters.organizationId, renters.id],
    }).onDelete("restrict"),
    uniqueIndex("tenancy_renters_tenancy_renter_uidx").on(t.tenancyId, t.renterId),
    uniqueIndex("tenancy_renters_one_primary_uidx").on(t.tenancyId).where(sql`${t.isPrimary}`),
    index("tenancy_renters_org_renter_idx").on(t.organizationId, t.renterId),
  ],
);

/** Dated rent terms (manifest §5.5). Append-only once the tenancy leaves draft (trigger, 0005). */
export const tenancyTermsHistory = pgTable(
  "tenancy_terms_history",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: uuid().notNull(),
    tenancyId: uuid().notNull(),
    effectiveFrom: date({ mode: "string" }).notNull(),
    rentPaise: bigint({ mode: "bigint" }).notNull(),
    maintenanceChargePaise: bigint({ mode: "bigint" }).notNull().default(sql`0`),
    currency: text().notNull().default("INR"),
    reason: termsReason().notNull(),
    note: text(),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
    createdByUserId: uuid().references(() => user.id, { onDelete: "restrict" }),
  },
  (t) => [
    foreignKey({
      name: "tenancy_terms_tenancy_fk",
      columns: [t.organizationId, t.tenancyId],
      foreignColumns: [tenancies.organizationId, tenancies.id],
    }).onDelete("restrict"),
    uniqueIndex("tenancy_terms_tenancy_effective_uidx").on(t.tenancyId, t.effectiveFrom),
    check("tenancy_terms_rent_chk", sql`${t.rentPaise} > 0`),
    check("tenancy_terms_maintenance_chk", sql`${t.maintenanceChargePaise} >= 0`),
  ],
);

/** User-visible tenancy timeline. Append-only (trigger, 0005). */
export const tenancyEvents = pgTable(
  "tenancy_events",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: uuid().notNull(),
    tenancyId: uuid().notNull(),
    type: text().notNull(),
    occurredAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
    actorUserId: uuid().references(() => user.id, { onDelete: "restrict" }),
    data: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    sequence: integer().generatedAlwaysAsIdentity(),
  },
  (t) => [
    foreignKey({
      name: "tenancy_events_tenancy_fk",
      columns: [t.organizationId, t.tenancyId],
      foreignColumns: [tenancies.organizationId, tenancies.id],
    }).onDelete("restrict"),
    index("tenancy_events_tenancy_idx").on(t.tenancyId, t.occurredAt),
  ],
);
