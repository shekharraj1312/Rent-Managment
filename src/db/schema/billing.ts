import { sql } from "drizzle-orm";
import { bigint, check, date, foreignKey, index, integer, jsonb, pgTable, primaryKey, smallint, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { newId } from "@/lib/ids";
import { organization, user } from "./auth";
import { properties, propertyUnits } from "./properties";
import { renters, tenancies } from "./tenancies";
import { creditKind, depositKind, invoiceKind, invoiceStatus, lineItemKind, paymentMethod, paymentStatus, receiptStatus } from "./enums";

/*
 * Financial tables (M4). History is never overwritten: line items,
 * allocations, credit and deposit transactions are append-only, and
 * invoice/payment/receipt rows only change status (triggers in 0007).
 */

const created = {
  createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  /** Null for the scheduled job. */
  createdByUserId: uuid().references(() => user.id, { onDelete: "restrict" }),
};

const org = () =>
  uuid()
    .notNull()
    .references(() => organization.id, { onDelete: "restrict" });

/** Sequential numbers per organization, document type and financial year (APPROACH §6). */
export const documentCounters = pgTable(
  "document_counters",
  {
    organizationId: org(),
    documentType: text({ enum: ["invoice", "receipt"] }).notNull(),
    financialYear: text().notNull(),
    lastValue: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.documentType, t.financialYear] }), check("document_counters_value_chk", sql`${t.lastValue} >= 0`)],
);

export const rentInvoices = pgTable(
  "rent_invoices",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: org(),
    propertyId: uuid().notNull(),
    unitId: uuid().notNull(),
    tenancyId: uuid().notNull(),
    number: text().notNull(),
    kind: invoiceKind().notNull().default("rent"),
    status: invoiceStatus().notNull().default("open"),
    periodStart: date({ mode: "string" }),
    periodEnd: date({ mode: "string" }),
    issueDate: date({ mode: "string" }).notNull(),
    dueDate: date({ mode: "string" }).notNull(),
    /** Copied from the tenancy when issued, so overdue is stable. */
    graceDays: smallint().notNull(),
    totalPaise: bigint({ mode: "bigint" }).notNull(),
    amountPaidPaise: bigint({ mode: "bigint" }).notNull().default(sql`0`),
    currency: text().notNull().default("INR"),
    notes: text(),
    voidedAt: timestamp({ withTimezone: true }),
    voidedByUserId: uuid().references(() => user.id, { onDelete: "restrict" }),
    voidReason: text(),
    ...created,
    updatedAt: timestamp({ withTimezone: true }).defaultNow().notNull().$onUpdate(() => new Date()),
  },
  (t) => [
    unique("rent_invoices_org_id_uq").on(t.organizationId, t.id),
    unique("rent_invoices_org_number_uq").on(t.organizationId, t.number),
    // One live invoice per tenancy per period; a voided one can be reissued (APPROACH §6).
    uniqueIndex("rent_invoices_tenancy_period_uidx").on(t.tenancyId, t.periodStart).where(sql`${t.status} <> 'void' and ${t.kind} = 'rent'`),
    foreignKey({ name: "rent_invoices_tenancy_fk", columns: [t.organizationId, t.tenancyId], foreignColumns: [tenancies.organizationId, tenancies.id] }).onDelete("restrict"),
    foreignKey({
      name: "rent_invoices_unit_fk",
      columns: [t.organizationId, t.propertyId, t.unitId],
      foreignColumns: [propertyUnits.organizationId, propertyUnits.propertyId, propertyUnits.id],
    }).onDelete("restrict"),
    index("rent_invoices_org_status_due_idx").on(t.organizationId, t.status, t.dueDate),
    index("rent_invoices_org_tenancy_idx").on(t.organizationId, t.tenancyId),
    index("rent_invoices_org_property_idx").on(t.organizationId, t.propertyId),
    check("rent_invoices_total_chk", sql`${t.totalPaise} >= 0`),
    check("rent_invoices_paid_chk", sql`${t.amountPaidPaise} >= 0 and ${t.amountPaidPaise} <= ${t.totalPaise}`),
    check(
      "rent_invoices_status_chk",
      sql`${t.status} = 'draft' or (${t.status} = 'void' and ${t.amountPaidPaise} = 0) or ${t.status} = (case when ${t.amountPaidPaise} = ${t.totalPaise} then 'paid' when ${t.amountPaidPaise} = 0 then 'open' else 'partially_paid' end)::invoice_status`,
    ),
    check("rent_invoices_void_chk", sql`(${t.status} = 'void') = (${t.voidedAt} is not null)`),
    check("rent_invoices_period_chk", sql`(${t.periodStart} is null) = (${t.periodEnd} is null) and (${t.periodEnd} is null or ${t.periodEnd} >= ${t.periodStart})`),
    check("rent_invoices_rent_period_chk", sql`${t.kind} <> 'rent' or ${t.periodStart} is not null`),
    check("rent_invoices_due_chk", sql`${t.dueDate} >= ${t.issueDate} or ${t.periodStart} is not null`),
    check("rent_invoices_grace_chk", sql`${t.graceDays} between 0 and 60`),
  ],
);

export const invoiceLineItems = pgTable(
  "invoice_line_items",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: org(),
    invoiceId: uuid().notNull(),
    kind: lineItemKind().notNull(),
    description: text().notNull(),
    /** Signed: discounts are negative; adjustments either way. */
    amountPaise: bigint({ mode: "bigint" }).notNull(),
    /** How the amount was worked out, shown on the invoice (e.g. proration). */
    calculation: text(),
    ...created,
  },
  (t) => [
    foreignKey({ name: "invoice_line_items_invoice_fk", columns: [t.organizationId, t.invoiceId], foreignColumns: [rentInvoices.organizationId, rentInvoices.id] }).onDelete("restrict"),
    index("invoice_line_items_invoice_idx").on(t.invoiceId),
    check(
      "invoice_line_items_sign_chk",
      sql`(${t.kind} = 'discount' and ${t.amountPaise} < 0) or (${t.kind} = 'adjustment' and ${t.amountPaise} <> 0) or (${t.kind} not in ('discount','adjustment') and ${t.amountPaise} >= 0)`,
    ),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: org(),
    propertyId: uuid().notNull(),
    tenancyId: uuid().notNull(),
    payerRenterId: uuid(),
    amountPaise: bigint({ mode: "bigint" }).notNull(),
    currency: text().notNull().default("INR"),
    method: paymentMethod().notNull(),
    paidOn: date({ mode: "string" }).notNull(),
    reference: text(),
    notes: text(),
    status: paymentStatus().notNull().default("recorded"),
    /** Client-generated key: a double-submitted form records one payment. */
    idempotencyKey: uuid(),
    /** Gateway payments (later): unique provider event, so webhook retries can't duplicate. */
    provider: text(),
    providerEventId: text(),
    reversedAt: timestamp({ withTimezone: true }),
    ...created,
    updatedAt: timestamp({ withTimezone: true }).defaultNow().notNull().$onUpdate(() => new Date()),
  },
  (t) => [
    unique("payments_org_id_uq").on(t.organizationId, t.id),
    unique("payments_org_idempotency_uq").on(t.organizationId, t.idempotencyKey),
    unique("payments_provider_event_uq").on(t.provider, t.providerEventId),
    foreignKey({ name: "payments_tenancy_fk", columns: [t.organizationId, t.tenancyId], foreignColumns: [tenancies.organizationId, tenancies.id] }).onDelete("restrict"),
    foreignKey({ name: "payments_property_fk", columns: [t.organizationId, t.propertyId], foreignColumns: [properties.organizationId, properties.id] }).onDelete("restrict"),
    foreignKey({ name: "payments_payer_fk", columns: [t.organizationId, t.payerRenterId], foreignColumns: [renters.organizationId, renters.id] }).onDelete("restrict"),
    index("payments_org_paid_on_idx").on(t.organizationId, t.paidOn),
    index("payments_org_tenancy_idx").on(t.organizationId, t.tenancyId),
    check("payments_amount_chk", sql`${t.amountPaise} > 0`),
    check("payments_reversed_chk", sql`(${t.status} = 'reversed') = (${t.reversedAt} is not null)`),
    check("payments_provider_chk", sql`(${t.provider} is null) = (${t.providerEventId} is null)`),
  ],
);

/** Renter credit per tenancy (advance / overpayment), as a ledger. Balance = sum, never negative. */
export const creditTransactions = pgTable(
  "credit_transactions",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: org(),
    tenancyId: uuid().notNull(),
    kind: creditKind().notNull(),
    amountPaise: bigint({ mode: "bigint" }).notNull(),
    paymentId: uuid(),
    invoiceId: uuid(),
    note: text(),
    ...created,
  },
  (t) => [
    unique("credit_transactions_org_id_uq").on(t.organizationId, t.id),
    foreignKey({ name: "credit_transactions_tenancy_fk", columns: [t.organizationId, t.tenancyId], foreignColumns: [tenancies.organizationId, tenancies.id] }).onDelete("restrict"),
    foreignKey({ name: "credit_transactions_payment_fk", columns: [t.organizationId, t.paymentId], foreignColumns: [payments.organizationId, payments.id] }).onDelete("restrict"),
    foreignKey({ name: "credit_transactions_invoice_fk", columns: [t.organizationId, t.invoiceId], foreignColumns: [rentInvoices.organizationId, rentInvoices.id] }).onDelete("restrict"),
    index("credit_transactions_tenancy_idx").on(t.organizationId, t.tenancyId),
    check(
      "credit_transactions_sign_chk",
      sql`(${t.kind} = 'overpayment' and ${t.amountPaise} > 0) or (${t.kind} in ('applied','refund') and ${t.amountPaise} < 0) or (${t.kind} = 'reversal' and ${t.amountPaise} <> 0)`,
    ),
  ],
);

/** Money applied to an invoice, from a payment or from credit. Reversals add negative rows. */
export const paymentAllocations = pgTable(
  "payment_allocations",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: org(),
    invoiceId: uuid().notNull(),
    paymentId: uuid(),
    creditTransactionId: uuid(),
    amountPaise: bigint({ mode: "bigint" }).notNull(),
    reversesAllocationId: uuid(),
    ...created,
  },
  (t) => [
    foreignKey({ name: "payment_allocations_invoice_fk", columns: [t.organizationId, t.invoiceId], foreignColumns: [rentInvoices.organizationId, rentInvoices.id] }).onDelete("restrict"),
    foreignKey({ name: "payment_allocations_payment_fk", columns: [t.organizationId, t.paymentId], foreignColumns: [payments.organizationId, payments.id] }).onDelete("restrict"),
    foreignKey({
      name: "payment_allocations_credit_fk",
      columns: [t.organizationId, t.creditTransactionId],
      foreignColumns: [creditTransactions.organizationId, creditTransactions.id],
    }).onDelete("restrict"),
    uniqueIndex("payment_allocations_reverses_uidx").on(t.reversesAllocationId),
    index("payment_allocations_invoice_idx").on(t.invoiceId),
    index("payment_allocations_payment_idx").on(t.paymentId),
    check("payment_allocations_source_chk", sql`(${t.paymentId} is null) <> (${t.creditTransactionId} is null)`),
    check("payment_allocations_amount_chk", sql`${t.amountPaise} <> 0 and ((${t.amountPaise} < 0) = (${t.reversesAllocationId} is not null))`),
  ],
);

export const paymentReversals = pgTable(
  "payment_reversals",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: org(),
    paymentId: uuid().notNull(),
    reason: text().notNull(),
    ...created,
  },
  (t) => [
    unique("payment_reversals_payment_uq").on(t.paymentId),
    foreignKey({ name: "payment_reversals_payment_fk", columns: [t.organizationId, t.paymentId], foreignColumns: [payments.organizationId, payments.id] }).onDelete("restrict"),
    check("payment_reversals_reason_chk", sql`length(trim(${t.reason})) >= 3`),
  ],
);

export type ReceiptSnapshot = {
  number: string;
  issuedOn: string;
  organizationName: string;
  landlordName: string;
  landlordPan: string | null;
  landlordPhone: string | null;
  landlordCity: string;
  renterName: string;
  renterPhone: string | null;
  propertyName: string;
  unitName: string;
  amountPaise: string;
  method: string;
  paidOn: string;
  reference: string | null;
  recordedBy: string | null;
  recordedAt: string;
  /** What the money was for. */
  lines: { invoiceNumber: string; period: string | null; amountPaise: string; settled: boolean }[];
  creditPaise: string;
  /** full: every invoice paid off; partial: something still owed on them; advance: credit only. */
  coverage: "full" | "partial" | "advance";
};

/** One receipt per payment. The snapshot freezes what was printed (manifest §5.9). */
export const rentReceipts = pgTable(
  "rent_receipts",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: org(),
    paymentId: uuid().notNull(),
    number: text().notNull(),
    status: receiptStatus().notNull().default("issued"),
    snapshot: jsonb().$type<ReceiptSnapshot>().notNull(),
    issuedAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
    cancelledAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    unique("rent_receipts_org_id_uq").on(t.organizationId, t.id),
    unique("rent_receipts_org_number_uq").on(t.organizationId, t.number),
    unique("rent_receipts_payment_uq").on(t.paymentId),
    foreignKey({ name: "rent_receipts_payment_fk", columns: [t.organizationId, t.paymentId], foreignColumns: [payments.organizationId, payments.id] }).onDelete("restrict"),
    check("rent_receipts_cancel_chk", sql`(${t.status} = 'cancelled') = (${t.cancelledAt} is not null)`),
  ],
);

/** Security deposit ledger per tenancy (APPROACH §8). Balance held = sum. Agreed amount lives on the tenancy. */
export const depositTransactions = pgTable(
  "deposit_transactions",
  {
    id: uuid().primaryKey().$defaultFn(newId),
    organizationId: org(),
    propertyId: uuid().notNull(),
    tenancyId: uuid().notNull(),
    kind: depositKind().notNull(),
    /** Signed: received +, deduction and refund −, adjustment either way. */
    amountPaise: bigint({ mode: "bigint" }).notNull(),
    method: paymentMethod(),
    occurredOn: date({ mode: "string" }).notNull(),
    reference: text(),
    note: text(),
    /** A deduction applied to unpaid rent points at the payment it created. */
    paymentId: uuid(),
    ...created,
  },
  (t) => [
    foreignKey({ name: "deposit_transactions_tenancy_fk", columns: [t.organizationId, t.tenancyId], foreignColumns: [tenancies.organizationId, tenancies.id] }).onDelete("restrict"),
    foreignKey({ name: "deposit_transactions_payment_fk", columns: [t.organizationId, t.paymentId], foreignColumns: [payments.organizationId, payments.id] }).onDelete("restrict"),
    index("deposit_transactions_tenancy_idx").on(t.organizationId, t.tenancyId),
    index("deposit_transactions_property_idx").on(t.organizationId, t.propertyId),
    check(
      "deposit_transactions_sign_chk",
      sql`(${t.kind} = 'received' and ${t.amountPaise} > 0) or (${t.kind} in ('deduction','refund') and ${t.amountPaise} < 0) or (${t.kind} = 'adjustment' and ${t.amountPaise} <> 0)`,
    ),
    check("deposit_transactions_deduction_note_chk", sql`${t.kind} <> 'deduction' or length(trim(coalesce(${t.note}, ''))) > 0`),
  ],
);
