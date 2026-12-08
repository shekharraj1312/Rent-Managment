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

/** Manifest §5.5. `pending_approval`, `expired` and `moved_out` are reached in later milestones. */
export const tenancyStatus = pgEnum("tenancy_status", [
  "draft",
  "pending_approval",
  "scheduled",
  "active",
  "notice_given",
  "expired",
  "moved_out",
  "cancelled",
]);
export const billingPeriod = pgEnum("billing_period", ["calendar_month", "anniversary"]);
export const firstPeriodRule = pgEnum("first_period_rule", ["prorate", "full", "skip"]);
export const termsReason = pgEnum("terms_reason", ["initial", "renewal", "revision"]);
export const renterVerification = pgEnum("renter_verification", ["not_verified", "verified", "failed"]);
export const communicationPreference = pgEnum("communication_preference", ["whatsapp", "sms", "email", "none"]);
export const noticeParty = pgEnum("notice_party", ["landlord", "renter"]);
