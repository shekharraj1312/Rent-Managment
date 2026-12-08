import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  foreignKey,
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { newId } from "@/lib/ids";
import { member, organization, user } from "./auth";
import { areaUnit, furnishing, propertyType, recordStatus, unitStatus } from "./enums";

const audit = {
  createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp({ withTimezone: true }).defaultNow().notNull().$onUpdate(() => new Date()),
  createdByUserId: uuid().references(() => user.id, { onDelete: "restrict" }),
  updatedByUserId: uuid().references(() => user.id, { onDelete: "restrict" }),
};

export const properties = pgTable(
  "properties",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: uuid()
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    name: text().notNull(),
    type: propertyType().notNull(),
    addressLine1: text().notNull(),
    addressLine2: text(),
    locality: text(),
    city: text().notNull(),
    district: text(),
    state: text().notNull(),
    pinCode: text().notNull(),
    country: text().notNull().default("IN"),
    latitude: numeric({ precision: 9, scale: 6 }),
    longitude: numeric({ precision: 9, scale: 6 }),
    description: text(),
    amenities: text().array().notNull().default(sql`'{}'::text[]`),
    /** For managers handling several owners' properties. */
    ownerName: text(),
    ownerPhone: text(),
    status: recordStatus().notNull().default("active"),
    archivedAt: timestamp({ withTimezone: true }),
    ...audit,
  },
  (t) => [
    // Target for composite FKs from child tables: a child can never point at another org's property.
    unique("properties_org_id_uq").on(t.organizationId, t.id),
    uniqueIndex("properties_org_name_uidx").on(t.organizationId, sql`lower(${t.name})`),
    index("properties_org_status_idx").on(t.organizationId, t.status),
    index("properties_org_city_idx").on(t.organizationId, t.city),
    index("properties_org_created_idx").on(t.organizationId, t.createdAt.desc()),
    check("properties_pin_chk", sql`${t.pinCode} ~ '^[1-9][0-9]{5}$'`),
    check("properties_lat_chk", sql`${t.latitude} is null or ${t.latitude} between -90 and 90`),
    check("properties_lng_chk", sql`${t.longitude} is null or ${t.longitude} between -180 and 180`),
    check("properties_archived_chk", sql`(${t.status} = 'archived') = (${t.archivedAt} is not null)`),
  ],
);

export const propertyUnits = pgTable(
  "property_units",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: uuid().notNull(),
    propertyId: uuid().notNull(),
    name: text().notNull(),
    floor: text(),
    configuration: text(),
    area: numeric({ precision: 10, scale: 2 }),
    areaUnit: areaUnit(),
    furnishing: furnishing().notNull().default("unfurnished"),
    /** Integer paise. */
    expectedRentPaise: bigint({ mode: "bigint" }),
    defaultDepositPaise: bigint({ mode: "bigint" }),
    currency: text().notNull().default("INR"),
    status: unitStatus().notNull().default("vacant"),
    notes: text(),
    ...audit,
  },
  (t) => [
    foreignKey({
      name: "property_units_property_fk",
      columns: [t.organizationId, t.propertyId],
      foreignColumns: [properties.organizationId, properties.id],
    }).onDelete("restrict"),
    unique("property_units_org_id_uq").on(t.organizationId, t.id),
    // Target for tenancies' (org, property, unit) FK: proves the unit belongs to the property.
    unique("property_units_org_property_id_uq").on(t.organizationId, t.propertyId, t.id),
    uniqueIndex("property_units_property_name_uidx").on(t.propertyId, sql`lower(${t.name})`),
    index("property_units_org_property_idx").on(t.organizationId, t.propertyId),
    index("property_units_org_status_idx").on(t.organizationId, t.status),
    check("property_units_rent_chk", sql`${t.expectedRentPaise} is null or ${t.expectedRentPaise} >= 0`),
    check("property_units_deposit_chk", sql`${t.defaultDepositPaise} is null or ${t.defaultDepositPaise} >= 0`),
    check("property_units_area_chk", sql`${t.area} is null or ${t.area} > 0`),
    check("property_units_area_unit_chk", sql`(${t.area} is null) = (${t.areaUnit} is null)`),
  ],
);

/** Which properties a property manager may work on (manifest §13.2 #3). */
export const propertyAssignments = pgTable(
  "property_assignments",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: uuid().notNull(),
    propertyId: uuid().notNull(),
    memberId: uuid().notNull(),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
    createdByUserId: uuid().references(() => user.id, { onDelete: "restrict" }),
  },
  (t) => [
    foreignKey({
      name: "property_assignments_property_fk",
      columns: [t.organizationId, t.propertyId],
      foreignColumns: [properties.organizationId, properties.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "property_assignments_member_fk",
      columns: [t.organizationId, t.memberId],
      foreignColumns: [member.organizationId, member.id],
    }).onDelete("cascade"),
    uniqueIndex("property_assignments_member_property_uidx").on(t.memberId, t.propertyId),
    index("property_assignments_org_property_idx").on(t.organizationId, t.propertyId),
  ],
);

