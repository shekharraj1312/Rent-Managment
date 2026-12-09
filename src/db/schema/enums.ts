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

/* Billing (M4). Overdue is derived at read time, never stored (APPROACH §7). */
export const invoiceStatus = pgEnum("invoice_status", ["draft", "open", "partially_paid", "paid", "void"]);
/** rent: one billing period (unique per tenancy); final: move-out statement; adhoc: one-off charge. */
export const invoiceKind = pgEnum("invoice_kind", ["rent", "final", "adhoc"]);
export const lineItemKind = pgEnum("line_item_kind", ["rent", "maintenance", "charge", "late_fee", "tax", "discount", "adjustment"]);
export const paymentMethod = pgEnum("payment_method", ["cash", "bank_transfer", "upi", "cheque", "payment_gateway", "deposit", "other"]);
export const paymentStatus = pgEnum("payment_status", ["recorded", "reversed"]);
export const creditKind = pgEnum("credit_kind", ["overpayment", "applied", "reversal", "refund"]);
export const receiptStatus = pgEnum("receipt_status", ["issued", "cancelled"]);
export const depositKind = pgEnum("deposit_kind", ["received", "deduction", "refund", "adjustment"]);

// M5: operations
export const maintenanceStatus = pgEnum("maintenance_status", ["open", "in_progress", "resolved", "closed"]);
export const maintenancePriority = pgEnum("maintenance_priority", ["low", "normal", "high", "urgent"]);
export const maintenanceCategory = pgEnum("maintenance_category", ["plumbing", "electrical", "appliance", "carpentry", "painting", "cleaning", "pest_control", "structural", "other"]);
export const maintenanceCommentKind = pgEnum("maintenance_comment_kind", ["comment", "status_change"]);
export const expenseCategory = pgEnum("expense_category", [
  "repairs",
  "painting",
  "plumbing",
  "electrical",
  "cleaning",
  "property_tax",
  "insurance",
  "utilities",
  "society_charges",
  "brokerage",
  "other",
]);
export const expenseStatus = pgEnum("expense_status", ["recorded", "void"]);
export const notificationChannel = pgEnum("notification_channel", ["in_app", "email"]);
export const notificationStatus = pgEnum("notification_status", ["pending", "sent", "failed", "skipped"]);
export const notificationKind = pgEnum("notification_kind", [
  "rent_due_soon",
  "rent_due_today",
  "rent_overdue",
  "manual_reminder",
  "payment_received",
  "maintenance_raised",
  "maintenance_updated",
  "portal_invitation",
]);
