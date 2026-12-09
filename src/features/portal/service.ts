import "server-only";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import {
  invoiceLineItems,
  organization,
  organizationSettings,
  paymentAllocations,
  payments,
  properties,
  propertyUnits,
  rentInvoices,
  rentReceipts,
  renters,
  tenancies,
} from "@/db/schema";
import type { Database, DbOrTx } from "@/server/db";
import { AccessDeniedError } from "@/server/permissions/errors";
import { renterTenancyCondition, type RenterContext } from "@/server/permissions/renter-context";
import { writeAudit } from "@/server/audit/audit";
import { todayIST, type BusinessDate } from "@/lib/business-dates";
import type { PortalContactData } from "./validation";

/*
 * Read-only views of the signed-in renter's own tenancies (manifest §5.11).
 * Every query is filtered by renterTenancyCondition; nothing here takes an
 * organization id from input.
 */

const LIVE = ["scheduled", "active", "notice_given"];

const rentNowSql = (today: BusinessDate) => sql<string | null>`(
  select th.rent_paise from tenancy_terms_history th
  where th.tenancy_id = "tenancies"."id"
  order by (th.effective_from <= ${today}::date) desc,
           case when th.effective_from <= ${today}::date then th.effective_from end desc,
           th.effective_from asc
  limit 1)`;

const owedSql = sql<string>`coalesce((select sum(i.total_paise - i.amount_paid_paise) from rent_invoices i
  where i.tenancy_id = "tenancies"."id" and i.status in ('open','partially_paid')), 0)`;
const overdueSql = (today: BusinessDate) => sql<string>`coalesce((select sum(i.total_paise - i.amount_paid_paise) from rent_invoices i
  where i.tenancy_id = "tenancies"."id" and i.status in ('open','partially_paid') and ${today}::date > i.due_date + i.grace_days), 0)`;
const nextDueSql = sql<string | null>`(select min(i.due_date)::text from rent_invoices i
  where i.tenancy_id = "tenancies"."id" and i.status in ('open','partially_paid'))`;
const creditSql = sql<string>`coalesce((select sum(c.amount_paise) from credit_transactions c where c.tenancy_id = "tenancies"."id"), 0)`;
const depositSql = sql<string>`coalesce((select sum(d.amount_paise) from deposit_transactions d where d.tenancy_id = "tenancies"."id"), 0)`;

function tenancySelect(today: BusinessDate) {
  return {
    id: tenancies.id,
    organizationId: tenancies.organizationId,
    status: tenancies.status,
    startDate: tenancies.startDate,
    endDate: tenancies.endDate,
    dueDay: tenancies.dueDay,
    graceDays: tenancies.graceDays,
    noticeGivenOn: tenancies.noticeGivenOn,
    movedOutOn: tenancies.movedOutOn,
    depositAgreedPaise: tenancies.depositAgreedPaise,
    unitId: tenancies.unitId,
    propertyId: tenancies.propertyId,
    unitName: propertyUnits.name,
    propertyName: properties.name,
    addressLine: properties.addressLine1,
    city: properties.city,
    organizationName: organization.name,
    landlordName: organizationSettings.ownerName,
    landlordPhone: organizationSettings.contactPhone,
    landlordEmail: organizationSettings.contactEmail,
    rentNow: rentNowSql(today),
    owed: owedSql,
    overdue: overdueSql(today),
    nextDue: nextDueSql,
    credit: creditSql,
    depositHeld: depositSql,
  };
}

function tenancyFrom(dbx: DbOrTx, today: BusinessDate) {
  return dbx
    .select(tenancySelect(today))
    .from(tenancies)
    .innerJoin(propertyUnits, eq(propertyUnits.id, tenancies.unitId))
    .innerJoin(properties, eq(properties.id, tenancies.propertyId))
    .innerJoin(organization, eq(organization.id, tenancies.organizationId))
    .leftJoin(organizationSettings, eq(organizationSettings.organizationId, tenancies.organizationId));
}

function toTenancy(r: Awaited<ReturnType<typeof listRows>>[number]) {
  return {
    ...r,
    rentNowPaise: r.rentNow != null ? BigInt(r.rentNow) : null,
    owedPaise: BigInt(r.owed),
    overduePaise: BigInt(r.overdue),
    creditPaise: BigInt(r.credit),
    depositHeldPaise: BigInt(r.depositHeld),
    live: LIVE.includes(r.status),
  };
}

async function listRows(dbx: DbOrTx, ctx: RenterContext, today: BusinessDate) {
  return tenancyFrom(dbx, today)
    .where(renterTenancyCondition(ctx, tenancies.id, tenancies.organizationId))
    .orderBy(sql`case when ${tenancies.status} in ('active','notice_given','scheduled') then 0 else 1 end`, desc(tenancies.startDate));
}

export type PortalTenancy = ReturnType<typeof toTenancy>;

export async function listMyTenancies(dbx: DbOrTx, ctx: RenterContext, opts: { today?: BusinessDate } = {}) {
  return (await listRows(dbx, ctx, opts.today ?? todayIST())).map(toTenancy);
}

export async function getMyTenancy(dbx: DbOrTx, ctx: RenterContext, tenancyId: string, opts: { today?: BusinessDate } = {}) {
  const [row] = await tenancyFrom(dbx, opts.today ?? todayIST())
    .where(and(eq(tenancies.id, tenancyId), renterTenancyCondition(ctx, tenancies.id, tenancies.organizationId)))
    .limit(1);
  if (!row) throw new AccessDeniedError("tenancy_not_accessible");
  return toTenancy(row);
}

const invoiceVisible = (ctx: RenterContext) => and(ne(rentInvoices.status, "draft"), renterTenancyCondition(ctx, rentInvoices.tenancyId, rentInvoices.organizationId));

export async function listMyInvoices(dbx: DbOrTx, ctx: RenterContext, opts: { view?: "unpaid" | "all"; tenancyId?: string } = {}) {
  return dbx
    .select({
      id: rentInvoices.id,
      tenancyId: rentInvoices.tenancyId,
      number: rentInvoices.number,
      status: rentInvoices.status,
      periodStart: rentInvoices.periodStart,
      periodEnd: rentInvoices.periodEnd,
      dueDate: rentInvoices.dueDate,
      graceDays: rentInvoices.graceDays,
      totalPaise: rentInvoices.totalPaise,
      amountPaidPaise: rentInvoices.amountPaidPaise,
      unitName: propertyUnits.name,
      propertyName: properties.name,
    })
    .from(rentInvoices)
    .innerJoin(propertyUnits, eq(propertyUnits.id, rentInvoices.unitId))
    .innerJoin(properties, eq(properties.id, rentInvoices.propertyId))
    .where(
      and(
        invoiceVisible(ctx),
        opts.view === "unpaid" ? inArray(rentInvoices.status, ["open", "partially_paid"]) : undefined,
        opts.tenancyId ? eq(rentInvoices.tenancyId, opts.tenancyId) : undefined,
      ),
    )
    .orderBy(desc(rentInvoices.dueDate), desc(rentInvoices.createdAt))
    .limit(200);
}

export async function getMyInvoice(dbx: DbOrTx, ctx: RenterContext, invoiceId: string) {
  const [inv] = await dbx
    .select({ invoice: rentInvoices, unitName: propertyUnits.name, propertyName: properties.name, organizationName: organization.name })
    .from(rentInvoices)
    .innerJoin(propertyUnits, eq(propertyUnits.id, rentInvoices.unitId))
    .innerJoin(properties, eq(properties.id, rentInvoices.propertyId))
    .innerJoin(organization, eq(organization.id, rentInvoices.organizationId))
    .where(and(eq(rentInvoices.id, invoiceId), invoiceVisible(ctx)))
    .limit(1);
  if (!inv) throw new AccessDeniedError("invoice_not_accessible");
  const orgId = inv.invoice.organizationId;
  const [lines, allocations] = await Promise.all([
    dbx
      .select({ id: invoiceLineItems.id, description: invoiceLineItems.description, calculation: invoiceLineItems.calculation, amountPaise: invoiceLineItems.amountPaise })
      .from(invoiceLineItems)
      .where(and(eq(invoiceLineItems.organizationId, orgId), eq(invoiceLineItems.invoiceId, invoiceId)))
      .orderBy(asc(invoiceLineItems.createdAt)),
    dbx
      .select({
        id: paymentAllocations.id,
        amountPaise: paymentAllocations.amountPaise,
        createdAt: paymentAllocations.createdAt,
        paidOn: payments.paidOn,
        method: payments.method,
        receiptId: rentReceipts.id,
        receiptNumber: rentReceipts.number,
        fromCredit: sql<boolean>`${paymentAllocations.paymentId} is null`,
      })
      .from(paymentAllocations)
      .leftJoin(payments, eq(payments.id, paymentAllocations.paymentId))
      .leftJoin(rentReceipts, eq(rentReceipts.paymentId, payments.id))
      .where(and(eq(paymentAllocations.organizationId, orgId), eq(paymentAllocations.invoiceId, invoiceId)))
      .orderBy(asc(paymentAllocations.createdAt)),
  ]);
  return { ...inv, lines, allocations };
}

export async function listMyPayments(dbx: DbOrTx, ctx: RenterContext, opts: { tenancyId?: string } = {}) {
  return dbx
    .select({
      id: payments.id,
      tenancyId: payments.tenancyId,
      amountPaise: payments.amountPaise,
      method: payments.method,
      paidOn: payments.paidOn,
      reference: payments.reference,
      status: payments.status,
      receiptId: rentReceipts.id,
      receiptNumber: rentReceipts.number,
      receiptStatus: rentReceipts.status,
      unitName: propertyUnits.name,
      propertyName: properties.name,
    })
    .from(payments)
    .innerJoin(tenancies, eq(tenancies.id, payments.tenancyId))
    .innerJoin(propertyUnits, eq(propertyUnits.id, tenancies.unitId))
    .innerJoin(properties, eq(properties.id, payments.propertyId))
    .leftJoin(rentReceipts, eq(rentReceipts.paymentId, payments.id))
    .where(and(renterTenancyCondition(ctx, payments.tenancyId, payments.organizationId), opts.tenancyId ? eq(payments.tenancyId, opts.tenancyId) : undefined))
    .orderBy(desc(payments.paidOn), desc(payments.createdAt))
    .limit(200);
}

export async function getMyReceipt(dbx: DbOrTx, ctx: RenterContext, receiptId: string) {
  const [r] = await dbx
    .select({ id: rentReceipts.id, number: rentReceipts.number, status: rentReceipts.status, snapshot: rentReceipts.snapshot, tenancyId: payments.tenancyId })
    .from(rentReceipts)
    .innerJoin(payments, and(eq(payments.id, rentReceipts.paymentId), eq(payments.organizationId, rentReceipts.organizationId)))
    .where(and(eq(rentReceipts.id, receiptId), renterTenancyCondition(ctx, payments.tenancyId, payments.organizationId)))
    .limit(1);
  if (!r) throw new AccessDeniedError("receipt_not_accessible");
  return r;
}

/** The renter's own contact details, as each landlord holds them. */
export async function getMyContact(dbx: DbOrTx, ctx: RenterContext) {
  const ids = ctx.links.map((l) => l.renterId);
  const rows = await dbx
    .select({ id: renters.id, organizationId: renters.organizationId, phoneNumber: renters.phoneNumber, email: renters.email, communicationPreference: renters.communicationPreference })
    .from(renters)
    .where(inArray(renters.id, ids));
  // Only rows matching a live link (same organization).
  return rows.filter((r) => ctx.links.some((l) => l.renterId === r.id && l.organizationId === r.organizationId));
}

/**
 * Permitted self-service changes: email and how to be contacted. The mobile
 * number is the login and the landlord's key, so it isn't editable here.
 */
export async function updateMyContact(dbx: Database, ctx: RenterContext, input: PortalContactData, meta: { ipAddress?: string | null; userAgent?: string | null } = {}) {
  await dbx.transaction(async (tx) => {
    for (const link of ctx.links) {
      const res = await tx
        .update(renters)
        .set({
          email: input.email ?? null,
          communicationPreference: input.communicationPreference,
          communicationConsentAt: input.communicationPreference === "none" ? null : new Date(),
        })
        .where(and(eq(renters.organizationId, link.organizationId), eq(renters.id, link.renterId)))
        .returning({ id: renters.id });
      if (!res.length) continue;
      await writeAudit(tx, {
        organizationId: link.organizationId,
        actor: { type: "user", userId: ctx.userId },
        action: "renter.contact_updated_by_renter",
        entityType: "renter",
        entityId: link.renterId,
        metadata: { emailSet: Boolean(input.email), communicationPreference: input.communicationPreference },
        ...meta,
      });
    }
  });
}
