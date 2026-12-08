import { sql } from "drizzle-orm";
import { check, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { newId } from "@/lib/ids";
import { organization, user } from "./auth";
import { invitationStatus } from "./enums";

/**
 * Staff invitations by email OR Indian mobile number (manifest §3.2).
 * Only a SHA-256 hash of the one-time token is stored. Better Auth's own
 * `invitation` table is not used (it is email-only and its HTTP endpoints are
 * disabled) — see docs/DECISIONS.md ADR-015.
 */
export const memberInvitations = pgTable(
  "member_invitations",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: uuid()
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    email: text(),
    phoneNumber: text(),
    role: text().notNull(),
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
    uniqueIndex("member_invitations_token_uidx").on(t.tokenHash),
    index("member_invitations_org_status_idx").on(t.organizationId, t.status),
    check("member_invitations_contact_chk", sql`(${t.email} is not null) <> (${t.phoneNumber} is not null)`),
    check("member_invitations_role_chk", sql`${t.role} in ('owner','admin','property_manager','accountant')`),
    // At most one pending invitation per contact per organization.
    uniqueIndex("member_invitations_pending_email_uidx")
      .on(t.organizationId, sql`lower(${t.email})`)
      .where(sql`${t.status} = 'pending' and ${t.email} is not null`),
    uniqueIndex("member_invitations_pending_phone_uidx")
      .on(t.organizationId, t.phoneNumber)
      .where(sql`${t.status} = 'pending' and ${t.phoneNumber} is not null`),
  ],
);
