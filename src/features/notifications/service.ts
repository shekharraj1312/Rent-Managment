import "server-only";
import { orgTx } from "@/server/db/org-tx";
import { and, asc, count, desc, eq, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import {
  member,
  notifications,
  organization,
  organizationSettings,
  properties,
  propertyUnits,
  rentInvoices,
  renters,
  tenancies,
  tenancyRenters,
} from "@/db/schema";
import type { Database, DbOrTx } from "@/server/db";
import type { OrgContext } from "@/server/permissions/context";
import { requirePermission } from "@/server/permissions/context";
import { AccessDeniedError } from "@/server/permissions/errors";
import { propertyScopeCondition } from "@/server/permissions/property-scope";
import { roleHasPermission, type Permission } from "@/server/permissions/roles";
import type { RenterContext } from "@/server/permissions/renter-context";
import { writeAudit } from "@/server/audit/audit";
import { DomainError } from "@/server/actions";
import { env } from "@/server/env";
import { logger } from "@/server/logger";
import { getEmailProvider } from "@/server/integrations/email";
import { addDays, formatBusinessDate, todayIST, type BusinessDate } from "@/lib/business-dates";
import { reminderMessage, type ReminderKind } from "./templates";
import { reminderKindFor } from "./schedule";

export { reminderKindFor };

type Kind = (typeof notifications.$inferInsert)["kind"];
type Meta = { ipAddress?: string | null; userAgent?: string | null };

export const MAX_EMAIL_ATTEMPTS = 3;

export function appUrl(path: string) {
  return `${env().BETTER_AUTH_URL}${path}`;
}

/* ------------------------------------------------------------------ */
/* Queueing                                                            */
/* ------------------------------------------------------------------ */

type Common = {
  organizationId: string;
  kind: Kind;
  title: string;
  body: string;
  link?: string | null;
  invoiceId?: string | null;
  tenancyId?: string | null;
  ticketId?: string | null;
  createdByUserId?: string | null;
};

/**
 * Inserts one notification unless its idempotency key already exists, so a
 * job retry or double click never sends twice. In-app items are delivered
 * immediately; emails start pending and go out after the transaction.
 */
async function insertOnce(tx: DbOrTx, row: typeof notifications.$inferInsert) {
  const [inserted] = await tx
    .insert(notifications)
    .values(row)
    .onConflictDoNothing({ target: [notifications.organizationId, notifications.idempotencyKey] })
    .returning({ id: notifications.id, channel: notifications.channel });
  return inserted ?? null;
}

/** In-app notification for staff members who hold a permission (property managers only for their properties). */
export async function notifyStaff(tx: DbOrTx, n: Common & { propertyId: string; permission: Permission; key: string; exceptUserId?: string }) {
  const members = await tx
    .select({ userId: member.userId, role: member.role, memberId: member.id })
    .from(member)
    .where(and(eq(member.organizationId, n.organizationId), eq(member.status, "active")));
  const assigned = new Set(
    (
      await tx.execute<{ member_id: string }>(
        sql`select member_id from property_assignments where organization_id = ${n.organizationId} and property_id = ${n.propertyId}`,
      )
    ).rows.map((r) => r.member_id),
  );
  let sent = 0;
  for (const m of members) {
    if (m.userId === n.exceptUserId || !roleHasPermission(m.role, n.permission)) continue;
    if (m.role === "property_manager" && !assigned.has(m.memberId)) continue;
    const ok = await insertOnce(tx, {
      ...pick(n),
      channel: "in_app",
      recipientUserId: m.userId,
      status: "sent",
      sentAt: new Date(),
      idempotencyKey: `${n.key}:in_app:${m.userId}`,
    });
    if (ok) sent++;
  }
  return sent;
}

function pick(n: Common) {
  return {
    organizationId: n.organizationId,
    kind: n.kind,
    title: n.title,
    body: n.body,
    link: n.link ?? null,
    invoiceId: n.invoiceId ?? null,
    tenancyId: n.tenancyId ?? null,
    ticketId: n.ticketId ?? null,
    createdByUserId: n.createdByUserId ?? null,
  };
}

/** Renters on a tenancy with how they can be reached. */
export async function tenancyRecipients(tx: DbOrTx, organizationId: string, tenancyId: string) {
  return tx
    .select({
      renterId: renters.id,
      fullName: renters.fullName,
      email: renters.email,
      phoneNumber: renters.phoneNumber,
      preference: renters.communicationPreference,
      linked: sql<boolean>`exists (select 1 from renter_user_links l where l.renter_id = ${renters.id} and l.revoked_at is null)`,
    })
    .from(tenancyRenters)
    .innerJoin(renters, and(eq(renters.id, tenancyRenters.renterId), eq(renters.organizationId, tenancyRenters.organizationId)))
    .where(and(eq(tenancyRenters.organizationId, organizationId), eq(tenancyRenters.tenancyId, tenancyId)));
}

/**
 * Notifies the renters on a tenancy: in-app when they use the portal, and by
 * email when they have an address and haven't opted out (ADR-041).
 * Returns the ids of queued emails, to deliver after commit.
 */
export async function notifyRenters(
  tx: DbOrTx,
  n: Common & { tenancyId: string; key: string; email?: (r: { fullName: string }) => { subject: string; text: string }; portalLink?: string | null },
) {
  const people = await tenancyRecipients(tx, n.organizationId, n.tenancyId);
  const emailIds: string[] = [];
  let inApp = 0;
  for (const r of people) {
    if (r.linked) {
      const ok = await insertOnce(tx, {
        ...pick(n),
        link: n.portalLink ?? null,
        channel: "in_app",
        recipientRenterId: r.renterId,
        status: "sent",
        sentAt: new Date(),
        idempotencyKey: `${n.key}:in_app:${r.renterId}`,
      });
      if (ok) inApp++;
    }
    if (n.email && r.email && r.preference !== "none") {
      const msg = n.email(r);
      const ok = await insertOnce(tx, {
        ...pick(n),
        title: msg.subject,
        body: msg.text,
        link: n.portalLink ?? null,
        channel: "email",
        recipientRenterId: r.renterId,
        toAddress: r.email,
        status: "pending",
        idempotencyKey: `${n.key}:email:${r.renterId}`,
      });
      if (ok) emailIds.push(ok.id);
    }
  }
  return { inApp, emailIds, recipients: people.length };
}

/* ------------------------------------------------------------------ */
/* Email delivery                                                      */
/* ------------------------------------------------------------------ */

/**
 * Sends pending emails (by id, or every retryable one) and records the
 * outcome. Each row is claimed with SKIP LOCKED, so two runs never send the
 * same email. Failures are retried up to MAX_EMAIL_ATTEMPTS.
 */
export async function deliverEmails(dbx: Database, opts: { ids?: string[]; organizationId?: string; limit?: number } = {}) {
  if (opts.ids && opts.ids.length === 0) return { sent: 0, failed: 0 };
  const provider = getEmailProvider();
  let sent = 0;
  let failed = 0;
  const candidates = await dbx
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      and(
        eq(notifications.channel, "email"),
        inArray(notifications.status, ["pending", "failed"]),
        lt(notifications.attempts, MAX_EMAIL_ATTEMPTS),
        opts.ids ? inArray(notifications.id, opts.ids) : undefined,
        opts.organizationId ? eq(notifications.organizationId, opts.organizationId) : undefined,
      ),
    )
    .orderBy(asc(notifications.createdAt))
    .limit(opts.limit ?? 500);
  for (const { id } of candidates) {
    await dbx.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(notifications)
        .where(and(eq(notifications.id, id), inArray(notifications.status, ["pending", "failed"]), lt(notifications.attempts, MAX_EMAIL_ATTEMPTS)))
        .for("update", { skipLocked: true });
      if (!row) return;
      try {
        await provider.send({ to: row.toAddress!, subject: row.title, text: row.body });
        await tx
          .update(notifications)
          .set({ status: "sent", sentAt: new Date(), provider: provider.name, attempts: row.attempts + 1, error: null })
          .where(eq(notifications.id, id));
        sent++;
      } catch (err) {
        await tx
          .update(notifications)
          .set({ status: "failed", provider: provider.name, attempts: row.attempts + 1, error: err instanceof Error ? err.message.slice(0, 200) : "send failed" })
          .where(eq(notifications.id, id));
        failed++;
        logger.warn("notification_email_failed", { notificationId: id, attempt: row.attempts + 1 });
      }
    });
  }
  return { sent, failed };
}

/* ------------------------------------------------------------------ */
/* Rent reminders (APPROACH §9)                                        */
/* ------------------------------------------------------------------ */

/** Which reminder (if any) an invoice gets today under an organization's schedule. Pure, for tests. */
function invoiceFactsQuery(dbx: DbOrTx) {
  return dbx
    .select({
      invoice: rentInvoices,
      organizationName: organization.name,
      unitName: propertyUnits.name,
      propertyName: properties.name,
      tenancyStatus: tenancies.status,
    })
    .from(rentInvoices)
    .innerJoin(organization, eq(organization.id, rentInvoices.organizationId))
    .innerJoin(propertyUnits, eq(propertyUnits.id, rentInvoices.unitId))
    .innerJoin(properties, eq(properties.id, rentInvoices.propertyId))
    .innerJoin(tenancies, eq(tenancies.id, rentInvoices.tenancyId));
}

type FactsRow = Awaited<ReturnType<ReturnType<typeof invoiceFactsQuery>["where"]>>[number];

function periodLabel(i: { periodStart: string | null; periodEnd: string | null }) {
  return i.periodStart && i.periodEnd ? `${formatBusinessDate(i.periodStart)} – ${formatBusinessDate(i.periodEnd)}` : null;
}

export function invoiceFacts(r: FactsRow, renterName: string) {
  return {
    organizationName: r.organizationName,
    renterName,
    invoiceNumber: r.invoice.number,
    period: periodLabel(r.invoice),
    balancePaise: r.invoice.totalPaise - r.invoice.amountPaidPaise,
    dueDate: r.invoice.dueDate,
    unitLabel: `${r.propertyName} · ${r.unitName}`,
  };
}

async function queueReminder(tx: DbOrTx, r: FactsRow, kind: ReminderKind, key: string, createdByUserId: string | null) {
  const portalLink = `/portal/invoices/${r.invoice.id}`;
  const any = reminderMessage(kind, invoiceFacts(r, ""));
  return notifyRenters(tx, {
    organizationId: r.invoice.organizationId,
    tenancyId: r.invoice.tenancyId,
    invoiceId: r.invoice.id,
    kind,
    title: any.title,
    body: any.body,
    portalLink,
    key,
    createdByUserId,
    email: (p) => {
      const m = reminderMessage(kind, invoiceFacts(r, p.fullName.split(/\s+/)[0] ?? p.fullName), appUrl(portalLink));
      return { subject: m.emailSubject, text: m.text };
    },
  });
}

/** Daily job step: queue and send due reminders. Idempotent per invoice, kind, channel and day. */
export async function runReminders(dbx: Database, opts: { today?: BusinessDate; organizationId?: string } = {}) {
  const today = opts.today ?? todayIST();
  const orgs = await dbx
    .select({ organizationId: organizationSettings.organizationId, days: organizationSettings.reminderDaysBefore, every: organizationSettings.overdueReminderEveryDays, max: organizationSettings.overdueReminderMax })
    .from(organizationSettings)
    .where(and(eq(organizationSettings.remindersEnabled, true), isNull(organizationSettings.suspendedAt), opts.organizationId ? eq(organizationSettings.organizationId, opts.organizationId) : undefined));
  let queued = 0;
  const emailIds: string[] = [];
  for (const o of orgs) {
    const schedule = { reminderDaysBefore: o.days, overdueReminderEveryDays: o.every, overdueReminderMax: o.max };
    const horizon = addDays(today, Math.max(0, ...o.days));
    const rows = await invoiceFactsQuery(dbx).where(
      and(
        eq(rentInvoices.organizationId, o.organizationId),
        inArray(rentInvoices.status, ["open", "partially_paid"]),
        sql`${rentInvoices.totalPaise} > ${rentInvoices.amountPaidPaise}`,
        sql`${rentInvoices.dueDate} <= ${horizon}::date`,
        inArray(tenancies.status, ["active", "notice_given", "moved_out"]),
      ),
    );
    for (const r of rows) {
      const kind = reminderKindFor(r.invoice, today, schedule);
      if (!kind) continue;
      try {
        const res = await dbx.transaction((tx) => queueReminder(tx, r, kind, `reminder:${r.invoice.id}:${kind}:${today}`, null));
        queued += res.inApp + res.emailIds.length;
        emailIds.push(...res.emailIds);
      } catch (err) {
        logger.error("reminder_queue_failed", { invoiceId: r.invoice.id, error: err instanceof Error ? err.message : String(err) });
      }
    }
  }
  const delivery = await deliverEmails(dbx, { organizationId: opts.organizationId });
  return { today, queued, emailsQueued: emailIds.length, ...delivery };
}

/**
 * Landlord's "Send reminder" for one invoice: in-app and email now, at most
 * once a day per invoice. Returns the WhatsApp text for sharing by hand.
 */
export async function sendManualReminder(dbx: Database, ctx: OrgContext, invoiceId: string, opts: Meta & { today?: BusinessDate } = {}) {
  requirePermission(ctx, "notification:send");
  const today = opts.today ?? todayIST();
  const result = await orgTx(dbx, ctx, async (tx) => {
    const [r] = await invoiceFactsQuery(tx).where(
      and(eq(rentInvoices.organizationId, ctx.organizationId), eq(rentInvoices.id, invoiceId), propertyScopeCondition(ctx, rentInvoices.propertyId)),
    );
    if (!r) throw new AccessDeniedError("invoice_not_accessible");
    if (!["open", "partially_paid"].includes(r.invoice.status) || r.invoice.totalPaise <= r.invoice.amountPaidPaise) {
      throw new DomainError("Nothing is owed on this invoice.");
    }
    const res = await queueReminder(tx, r, "manual_reminder", `manual:${invoiceId}:${today}`, ctx.userId);
    if (res.recipients > 0 && res.inApp === 0 && res.emailIds.length === 0) {
      const [already] = await tx
        .select({ n: count() })
        .from(notifications)
        .where(and(eq(notifications.organizationId, ctx.organizationId), sql`${notifications.idempotencyKey} like ${`manual:${invoiceId}:${today}:%`}`));
      if ((already?.n ?? 0) > 0) throw new DomainError("A reminder for this invoice was already sent today. You can still share it on WhatsApp.");
    }
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "invoice.reminder_sent",
      entityType: "invoice",
      entityId: invoiceId,
      metadata: { inApp: res.inApp, emails: res.emailIds.length },
      ipAddress: opts.ipAddress,
      userAgent: opts.userAgent,
    });
    return { ...res, row: r };
  });
  const delivery = await deliverEmails(dbx, { ids: result.emailIds });
  return { inApp: result.inApp, emailsSent: delivery.sent, emailsFailed: delivery.failed };
}

/* ------------------------------------------------------------------ */
/* Inboxes and history                                                 */
/* ------------------------------------------------------------------ */

const INBOX_LIMIT = 50;

export async function listStaffInbox(dbx: DbOrTx, ctx: OrgContext) {
  return dbx
    .select({ id: notifications.id, kind: notifications.kind, title: notifications.title, body: notifications.body, link: notifications.link, readAt: notifications.readAt, createdAt: notifications.createdAt })
    .from(notifications)
    .where(and(eq(notifications.organizationId, ctx.organizationId), eq(notifications.recipientUserId, ctx.userId), eq(notifications.channel, "in_app")))
    .orderBy(desc(notifications.createdAt))
    .limit(INBOX_LIMIT);
}

export async function countStaffUnread(dbx: DbOrTx, ctx: OrgContext) {
  const [r] = await dbx
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.organizationId, ctx.organizationId), eq(notifications.recipientUserId, ctx.userId), eq(notifications.channel, "in_app"), isNull(notifications.readAt)));
  return r?.n ?? 0;
}

function renterInboxWhere(ctx: RenterContext): SQL {
  if (!ctx.links.length) return sql`false`;
  return or(...ctx.links.map((l) => and(eq(notifications.organizationId, l.organizationId), eq(notifications.recipientRenterId, l.renterId))))!;
}

export async function listRenterInbox(dbx: DbOrTx, ctx: RenterContext) {
  return dbx
    .select({ id: notifications.id, kind: notifications.kind, title: notifications.title, body: notifications.body, link: notifications.link, readAt: notifications.readAt, createdAt: notifications.createdAt, organizationName: organization.name })
    .from(notifications)
    .innerJoin(organization, eq(organization.id, notifications.organizationId))
    .where(and(renterInboxWhere(ctx), eq(notifications.channel, "in_app")))
    .orderBy(desc(notifications.createdAt))
    .limit(INBOX_LIMIT);
}

export async function countRenterUnread(dbx: DbOrTx, ctx: RenterContext) {
  const [r] = await dbx
    .select({ n: count() })
    .from(notifications)
    .where(and(renterInboxWhere(ctx), eq(notifications.channel, "in_app"), isNull(notifications.readAt)));
  return r?.n ?? 0;
}

export async function markStaffRead(dbx: DbOrTx, ctx: OrgContext, ids?: string[]) {
  await dbx
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.organizationId, ctx.organizationId),
        eq(notifications.recipientUserId, ctx.userId),
        eq(notifications.channel, "in_app"),
        isNull(notifications.readAt),
        ids ? inArray(notifications.id, ids) : undefined,
      ),
    );
}

export async function markRenterRead(dbx: DbOrTx, ctx: RenterContext, ids?: string[]) {
  await dbx
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(renterInboxWhere(ctx), eq(notifications.channel, "in_app"), isNull(notifications.readAt), ids ? inArray(notifications.id, ids) : undefined));
}

export const NOTIFICATION_LOG_PAGE_SIZE = 50;

/** Everything sent to renters, with delivery status: the history and failure view (manifest §5.8). */
export async function listNotificationLog(dbx: DbOrTx, ctx: OrgContext, query: { view: "all" | "failed"; page: number }) {
  requirePermission(ctx, "notification:read");
  const where = and(
    eq(notifications.organizationId, ctx.organizationId),
    sql`${notifications.recipientRenterId} is not null`,
    query.view === "failed" ? eq(notifications.status, "failed") : undefined,
    // Property managers see messages about tenancies in their assigned properties only.
    ctx.role === "property_manager"
      ? sql`exists (select 1 from tenancies t join property_assignments pa on pa.property_id = t.property_id and pa.organization_id = t.organization_id
          where t.id = ${notifications.tenancyId} and t.organization_id = ${ctx.organizationId} and pa.member_id = ${ctx.memberId})`
      : undefined,
  );
  const [rows, [total]] = await Promise.all([
    dbx
      .select({
        id: notifications.id,
        kind: notifications.kind,
        channel: notifications.channel,
        status: notifications.status,
        title: notifications.title,
        toAddress: notifications.toAddress,
        error: notifications.error,
        attempts: notifications.attempts,
        createdAt: notifications.createdAt,
        sentAt: notifications.sentAt,
        readAt: notifications.readAt,
        renterName: renters.fullName,
        invoiceId: notifications.invoiceId,
        ticketId: notifications.ticketId,
      })
      .from(notifications)
      .leftJoin(renters, and(eq(renters.id, notifications.recipientRenterId), eq(renters.organizationId, notifications.organizationId)))
      .where(where)
      .orderBy(desc(notifications.createdAt))
      .limit(NOTIFICATION_LOG_PAGE_SIZE)
      .offset((query.page - 1) * NOTIFICATION_LOG_PAGE_SIZE),
    dbx.select({ n: count() }).from(notifications).where(where),
  ]);
  return { rows, total: total?.n ?? 0, page: query.page, pageSize: NOTIFICATION_LOG_PAGE_SIZE };
}

/** Retry failed emails now (landlord's button on the failure view). */
export async function retryFailedEmails(dbx: Database, ctx: OrgContext) {
  requirePermission(ctx, "notification:send");
  return deliverEmails(dbx, { organizationId: ctx.organizationId, limit: 100 });
}
