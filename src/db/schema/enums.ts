import { pgEnum } from "drizzle-orm/pg-core";

export const propertyType = pgEnum("property_type", [
  "independent_house",
  "apartment_building",
  "apartment",
  "shop",
  "office",
  "warehouse",
  "other_residential",
  "other_commercial",
]);

export const recordStatus = pgEnum("record_status", ["active", "archived"]);

/** Manual unit states. "occupied" is set only by tenancy activation (M3). */
export const unitStatus = pgEnum("unit_status", ["vacant", "occupied", "reserved", "maintenance", "inactive"]);

export const furnishing = pgEnum("furnishing", ["unfurnished", "semi_furnished", "fully_furnished"]);

export const areaUnit = pgEnum("area_unit", ["sq_ft", "sq_m", "sq_yd"]);

export const invitationStatus = pgEnum("invitation_status", ["pending", "accepted", "revoked"]);
