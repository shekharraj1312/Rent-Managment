import { sql } from "drizzle-orm";
import { bigint, boolean, check, date, foreignKey, index, pgTable, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { newId } from "@/lib/ids";
import { organization, user } from "./auth";
import { properties, propertyUnits } from "./properties";
import { renters, tenancies } from "./tenancies";
import { rentInvoices } from "./billing";
import {
  expenseCategory,
  expenseStatus,
  invitationStatus,
  maintenanceCategory,
  maintenanceCommentKind,
  maintenancePriority,
  maintenanceStatus,
  notificationChannel,
  notificationKind,
  notificationStatus,
  paymentMethod,
} from "./enums";

const org = () =>
  uuid()
    .notNull()
    .references(() => organization.id, { onDelete: "restrict" });

/* ------------------------------------------------------------------ */
/* Renter portal (APPROACH §5 "Renter claim flow")                     */
/* ------------------------------------------------------------------ */

/**
 * A login (user) linked to a renter record. Renters are never organization
 * members; this table is their only way into an organization's data, and
 * only into tenancies they are on.
 */
export const renterUserLinks = pgTable(
  "renter_user_links",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: org(),
    renterId: uuid().notNull(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    invitationId: uuid(),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
    revokedAt: timestamp({ withTimezone: true }),
    revokedByUserId: uuid().references(() => user.id, { onDelete: "restrict" }),
  },
  (t) => [
    foreignKey({ name: "renter_user_links_renter_fk", columns: [t.organizationId, t.renterId], foreignColumns: [renters.organizationId, renters.id] }).onDelete("restrict"),
    // One live login per renter record.
    uniqueIndex("renter_user_links_renter_live_uidx").on(t.renterId).where(sql`${t.revokedAt} is null`),
    index("renter_user_links_user_idx").on(t.userId),
  ],
);

/** One-time portal invitation; only a SHA-256 hash of the token is stored (as ADR-015). */
export const portalInvitations = pgTable(
  "portal_invitations",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: org(),
    renterId: uuid().notNull(),
    tokenHash: text().notNull(),
    status: invitationStatus().notNull().default("pending"),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    invitedByUserId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    acceptedByUserId: uuid().references(() => user.id, { onDelete: "restrict" }),
    acceptedAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    foreignKey({ name: "portal_invitations_renter_fk", columns: [t.organizationId, t.renterId], foreignColumns: [renters.organizationId, renters.id] }).onDelete("restrict"),
    uniqueIndex("portal_invitations_token_uidx").on(t.tokenHash),
    uniqueIndex("portal_invitations_pending_renter_uidx").on(t.renterId).where(sql`${t.status} = 'pending'`),
  ],
);

/* ------------------------------------------------------------------ */
/* Maintenance (minimal, APPROACH §8)                                  */
/* ------------------------------------------------------------------ */

export const maintenanceTickets = pgTable(
  "maintenance_tickets",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: org(),
    propertyId: uuid().notNull(),
    unitId: uuid().notNull(),
    tenancyId: uuid(),
    title: text().notNull(),
    description: text(),
    category: maintenanceCategory().notNull().default("other"),
    priority: maintenancePriority().notNull().default("normal"),
    status: maintenanceStatus().notNull().default("open"),
    /** Who raised it: a staff member, or a renter through the portal. */
    raisedByUserId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    raisedByRenterId: uuid(),
    resolvedAt: timestamp({ withTimezone: true }),
    closedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp({ withTimezone: true }).defaultNow().notNull().$onUpdate(() => new Date()),
  },
  (t) => [
    unique("maintenance_tickets_org_id_uq").on(t.organizationId, t.id),
    foreignKey({
      name: "maintenance_tickets_unit_fk",
      columns: [t.organizationId, t.propertyId, t.unitId],
      foreignColumns: [propertyUnits.organizationId, propertyUnits.propertyId, propertyUnits.id],
    }).onDelete("restrict"),
    foreignKey({ name: "maintenance_tickets_tenancy_fk", columns: [t.organizationId, t.tenancyId], foreignColumns: [tenancies.organizationId, tenancies.id] }).onDelete("restrict"),
    foreignKey({ name: "maintenance_tickets_renter_fk", columns: [t.organizationId, t.raisedByRenterId], foreignColumns: [renters.organizationId, renters.id] }).onDelete("restrict"),
    index("maintenance_tickets_org_status_idx").on(t.organizationId, t.status),
    index("maintenance_tickets_org_tenancy_idx").on(t.organizationId, t.tenancyId),
    check("maintenance_tickets_title_chk", sql`length(trim(${t.title})) between 3 and 120`),
    check("maintenance_tickets_resolved_chk", sql`${t.status} not in ('resolved','closed') or ${t.resolvedAt} is not null`),
    check("maintenance_tickets_closed_chk", sql`(${t.status} = 'closed') = (${t.closedAt} is not null)`),
    check("maintenance_tickets_renter_tenancy_chk", sql`${t.raisedByRenterId} is null or ${t.tenancyId} is not null`),
  ],
);

/** Ticket thread, append-only. Internal notes are hidden from the renter. */
export const maintenanceComments = pgTable(
  "maintenance_comments",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: org(),
    ticketId: uuid().notNull(),
    kind: maintenanceCommentKind().notNull().default("comment"),
    body: text(),
    fromStatus: maintenanceStatus(),
    toStatus: maintenanceStatus(),
    internal: boolean().notNull().default(false),
    authorUserId: uuid().references(() => user.id, { onDelete: "restrict" }),
    authorRenterId: uuid(),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    foreignKey({
      name: "maintenance_comments_ticket_fk",
      columns: [t.organizationId, t.ticketId],
      foreignColumns: [maintenanceTickets.organizationId, maintenanceTickets.id],
    }).onDelete("restrict"),
    foreignKey({ name: "maintenance_comments_renter_fk", columns: [t.organizationId, t.authorRenterId], foreignColumns: [renters.organizationId, renters.id] }).onDelete("restrict"),
    index("maintenance_comments_ticket_idx").on(t.ticketId, t.createdAt),
    check("maintenance_comments_body_chk", sql`${t.kind} <> 'comment' or length(trim(coalesce(${t.body}, ''))) between 1 and 2000`),
    check("maintenance_comments_status_chk", sql`(${t.kind} = 'status_change') = (${t.toStatus} is not null)`),
    check("maintenance_comments_renter_public_chk", sql`${t.authorRenterId} is null or not ${t.internal}`),
  ],
);

/* ------------------------------------------------------------------ */
/* Expenses (manifest §5.10)                                           */
/* ------------------------------------------------------------------ */

/** Owner expenses. Financial history: only voided, never edited or deleted (trigger in 0009). */
export const expenses = pgTable(
  "expenses",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: org(),
    propertyId: uuid().notNull(),
    unitId: uuid(),
    category: expenseCategory().notNull(),
    amountPaise: bigint({ mode: "bigint" }).notNull(),
    currency: text().notNull().default("INR"),
    expenseDate: date({ mode: "string" }).notNull(),
    payee: text(),
    description: text(),
    method: paymentMethod(),
    reference: text(),
    maintenanceTicketId: uuid(),
    status: expenseStatus().notNull().default("recorded"),
    voidReason: text(),
    voidedAt: timestamp({ withTimezone: true }),
    voidedByUserId: uuid().references(() => user.id, { onDelete: "restrict" }),
    createdByUserId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    foreignKey({ name: "expenses_property_fk", columns: [t.organizationId, t.propertyId], foreignColumns: [properties.organizationId, properties.id] }).onDelete("restrict"),
    foreignKey({
      name: "expenses_unit_fk",
      columns: [t.organizationId, t.propertyId, t.unitId],
      foreignColumns: [propertyUnits.organizationId, propertyUnits.propertyId, propertyUnits.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "expenses_ticket_fk",
      columns: [t.organizationId, t.maintenanceTicketId],
      foreignColumns: [maintenanceTickets.organizationId, maintenanceTickets.id],
    }).onDelete("restrict"),
    index("expenses_org_date_idx").on(t.organizationId, t.expenseDate),
    check("expenses_amount_chk", sql`${t.amountPaise} > 0`),
    check("expenses_currency_chk", sql`${t.currency} = 'INR'`),
    check("expenses_void_chk", sql`(${t.status} = 'void') = (${t.voidedAt} is not null and ${t.voidReason} is not null)`),
  ],
);

/* ------------------------------------------------------------------ */
/* Notifications (APPROACH §9)                                         */
/* ------------------------------------------------------------------ */

/**
 * Every notification and delivery attempt: in-app items for staff
 * (recipient_user_id) or renters (recipient_renter_id), and emails with
 * their delivery status. The idempotency key makes job retries safe.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: org(),
    kind: notificationKind().notNull(),
    channel: notificationChannel().notNull(),
    recipientUserId: uuid().references(() => user.id, { onDelete: "restrict" }),
    recipientRenterId: uuid(),
    /** Email address used for an email notification. */
    toAddress: text(),
    title: text().notNull(),
    body: text().notNull(),
    /** In-app path to open, e.g. /portal/invoices/… */
    link: text(),
    invoiceId: uuid(),
    tenancyId: uuid(),
    ticketId: uuid(),
    status: notificationStatus().notNull().default("pending"),
    provider: text(),
    error: text(),
    idempotencyKey: text().notNull(),
    attempts: bigint({ mode: "number" }).notNull().default(0),
    sentAt: timestamp({ withTimezone: true }),
    readAt: timestamp({ withTimezone: true }),
    createdByUserId: uuid().references(() => user.id, { onDelete: "restrict" }),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique("notifications_org_idempotency_uq").on(t.organizationId, t.idempotencyKey),
    foreignKey({ name: "notifications_renter_fk", columns: [t.organizationId, t.recipientRenterId], foreignColumns: [renters.organizationId, renters.id] }).onDelete("restrict"),
    foreignKey({ name: "notifications_invoice_fk", columns: [t.organizationId, t.invoiceId], foreignColumns: [rentInvoices.organizationId, rentInvoices.id] }).onDelete("restrict"),
    foreignKey({ name: "notifications_tenancy_fk", columns: [t.organizationId, t.tenancyId], foreignColumns: [tenancies.organizationId, tenancies.id] }).onDelete("restrict"),
    index("notifications_user_inbox_idx").on(t.recipientUserId, t.createdAt).where(sql`${t.channel} = 'in_app'`),
    index("notifications_renter_inbox_idx").on(t.recipientRenterId, t.createdAt).where(sql`${t.channel} = 'in_app'`),
    index("notifications_org_created_idx").on(t.organizationId, t.createdAt),
    check("notifications_recipient_chk", sql`(${t.recipientUserId} is not null) <> (${t.recipientRenterId} is not null)`),
    check("notifications_email_chk", sql`${t.channel} <> 'email' or ${t.toAddress} is not null`),
    check("notifications_read_chk", sql`${t.readAt} is null or ${t.channel} = 'in_app'`),
  ],
);
