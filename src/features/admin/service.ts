import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { jobRuns, organizationSettings, session, user } from "@/db/schema";
import type { Database } from "@/server/db";
import { writeAudit } from "@/server/audit/audit";
import { DomainError } from "@/server/actions";
import type { PlatformAdminContext } from "@/server/auth/session";
import { AccessDeniedError } from "@/server/permissions/errors";
import { isPlaceholderEmail } from "@/server/auth/placeholder";
import { maskMobile, normalizeIndianMobile } from "@/lib/phone";
import type { AdminListQuery } from "./validation";

/**
 * Platform administration (manifest §5.13, ADR-045). Everything here is
 * counts, statuses and masked identifiers: no tenancy, renter, payment or
 * document content is ever returned, and every change is reason-coded and
 * audited with actor type `platform_admin`.
 */

type Meta = { ipAddress?: string | null; userAgent?: string | null };
export const ADMIN_PAGE_SIZE = 25;

function assertAdmin(admin: PlatformAdminContext | null | undefined): asserts admin is PlatformAdminContext {
  if (!admin?.userId) throw new AccessDeniedError("not_platform_admin");
}

/** Platform totals. */
export async function getPlatformMetrics(dbx: Database, admin: PlatformAdminContext) {
  assertAdmin(admin);
  const res = await dbx.execute<Record<string, number>>(sql`
    select
      (select count(*)::int from organization) as organizations,
      (select count(*)::int from organization_settings where suspended_at is not null) as suspended_organizations,
      (select count(*)::int from organization_settings where is_demo) as demo_organizations,
      (select count(*)::int from "user") as users,
      (select count(*)::int from "user" where created_at > now() - interval '30 days') as new_users_30d,
      (select count(*)::int from "user" where banned) as suspended_users,
      (select count(distinct user_id)::int from session where updated_at > now() - interval '7 days') as active_users_7d,
      (select count(*)::int from properties where status <> 'archived') as properties,
      (select count(*)::int from property_units where status <> 'inactive') as units,
      (select count(*)::int from tenancies where status in ('active','notice_given')) as active_tenancies,
      (select count(*)::int from renter_user_links where revoked_at is null) as portal_renters,
      (select count(*)::int from rent_invoices where created_at > now() - interval '30 days') as invoices_30d,
      (select count(*)::int from payments where created_at > now() - interval '30 days') as payments_30d
  `);
  return res.rows[0]!;
}

/** Organizations with activity counts only. */
export async function listOrganizationsForAdmin(dbx: Database, admin: PlatformAdminContext, q: AdminListQuery) {
  assertAdmin(admin);
  const search = q.q ? `%${q.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
  const where = search ? sql`where o.name ilike ${search}` : sql``;
  const offset = (q.page - 1) * ADMIN_PAGE_SIZE;
  const rows = await dbx.execute<{
    id: string;
    name: string;
    created_at: string;
    city: string | null;
    is_demo: boolean | null;
    suspended_at: string | null;
    suspended_reason: string | null;
    members: number;
    properties: number;
    units: number;
    active_tenancies: number;
    last_activity: string | null;
  }>(sql`
    select o.id, o.name, o.created_at, s.city, s.is_demo, s.suspended_at, s.suspended_reason,
      (select count(*)::int from member m where m.organization_id = o.id and m.status = 'active') as members,
      (select count(*)::int from properties p where p.organization_id = o.id and p.status <> 'archived') as properties,
      (select count(*)::int from property_units u where u.organization_id = o.id and u.status <> 'inactive') as units,
      (select count(*)::int from tenancies t where t.organization_id = o.id and t.status in ('active','notice_given')) as active_tenancies,
      (select max(a.created_at) from audit_logs a where a.organization_id = o.id) as last_activity
    from organization o
    left join organization_settings s on s.organization_id = o.id
    ${where}
    order by o.created_at desc
    limit ${ADMIN_PAGE_SIZE} offset ${offset}`);
  const total = await dbx.execute<{ n: number }>(sql`select count(*)::int as n from organization o ${where}`);
  return { rows: rows.rows, total: total.rows[0]!.n };
}

/** Users with a masked mobile; search by exact mobile number or name. */
export async function listUsersForAdmin(dbx: Database, admin: PlatformAdminContext, q: AdminListQuery) {
  assertAdmin(admin);
  const phone = q.q ? normalizeIndianMobile(q.q) : null;
  const search = q.q && !phone ? `%${q.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
  const where = phone ? sql`where u.phone_number = ${phone}` : search ? sql`where u.name ilike ${search}` : sql``;
  const offset = (q.page - 1) * ADMIN_PAGE_SIZE;
  const rows = await dbx.execute<{
    id: string;
    name: string;
    email: string;
    phone_number: string | null;
    role: string | null;
    banned: boolean | null;
    ban_reason: string | null;
    created_at: string;
    organizations: number;
    portal_links: number;
    last_seen: string | null;
  }>(sql`
    select u.id, u.name, u.email, u.phone_number, u.role, u.banned, u.ban_reason, u.created_at,
      (select count(*)::int from member m where m.user_id = u.id and m.status = 'active') as organizations,
      (select count(*)::int from renter_user_links l where l.user_id = u.id and l.revoked_at is null) as portal_links,
      (select max(s.updated_at) from session s where s.user_id = u.id) as last_seen
    from "user" u ${where}
    order by u.created_at desc
    limit ${ADMIN_PAGE_SIZE} offset ${offset}`);
  const total = await dbx.execute<{ n: number }>(sql`select count(*)::int as n from "user" u ${where}`);
  return {
    total: total.rows[0]!.n,
    rows: rows.rows.map(({ phone_number, email, ...r }) => ({
      ...r,
      mobile: phone_number ? maskMobile(phone_number) : null,
      email: isPlaceholderEmail(email) ? null : maskEmail(email),
    })),
  };
}

/** "sunita.devi@example.com" -> "s••••@example.com" */
export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at < 1) return "••••";
  return `${email[0]}••••${email.slice(at)}`;
}

/** Delivery health of notifications and background jobs. */
export async function getSystemHealth(dbx: Database, admin: PlatformAdminContext) {
  assertAdmin(admin);
  const notif = await dbx.execute<{ channel: string; status: string; n: number }>(sql`
    select channel::text, status::text, count(*)::int as n
    from notifications where created_at > now() - interval '7 days'
    group by 1, 2 order by 1, 2`);
  const pending = await dbx.execute<{ oldest: string | null; n: number }>(sql`
    select min(created_at) as oldest, count(*)::int as n from notifications where status = 'pending'`);
  const runs = await dbx
    .select()
    .from(jobRuns)
    .orderBy(sql`${jobRuns.startedAt} desc`)
    .limit(20);
  return { notifications: notif.rows, pending: pending.rows[0]!, runs };
}

export async function suspendOrganization(
  dbx: Database,
  admin: PlatformAdminContext,
  input: { organizationId: string; reason: string },
  meta: Meta = {},
) {
  assertAdmin(admin);
  await dbx.transaction(async (tx) => {
    const [row] = await tx
      .update(organizationSettings)
      .set({ suspendedAt: new Date(), suspendedReason: input.reason })
      .where(and(eq(organizationSettings.organizationId, input.organizationId), sql`${organizationSettings.suspendedAt} is null`))
      .returning({ id: organizationSettings.organizationId });
    if (!row) throw new DomainError("That organization does not exist or is already suspended.");
    await writeAudit(tx, {
      organizationId: input.organizationId,
      actor: { type: "platform_admin", userId: admin.userId },
      action: "organization.suspended",
      entityType: "organization",
      entityId: input.organizationId,
      metadata: { reason: input.reason },
      ...meta,
    });
  });
}

export async function reactivateOrganization(
  dbx: Database,
  admin: PlatformAdminContext,
  input: { organizationId: string; reason: string },
  meta: Meta = {},
) {
  assertAdmin(admin);
  await dbx.transaction(async (tx) => {
    const [row] = await tx
      .update(organizationSettings)
      .set({ suspendedAt: null, suspendedReason: null })
      .where(and(eq(organizationSettings.organizationId, input.organizationId), sql`${organizationSettings.suspendedAt} is not null`))
      .returning({ id: organizationSettings.organizationId });
    if (!row) throw new DomainError("That organization is not suspended.");
    await writeAudit(tx, {
      organizationId: input.organizationId,
      actor: { type: "platform_admin", userId: admin.userId },
      action: "organization.reactivated",
      entityType: "organization",
      entityId: input.organizationId,
      metadata: { reason: input.reason },
      ...meta,
    });
  });
}

/** Suspends a login (abuse review): it can't sign in, and every session ends now. */
export async function suspendUser(
  dbx: Database,
  admin: PlatformAdminContext,
  input: { userId: string; reason: string },
  meta: Meta = {},
) {
  assertAdmin(admin);
  if (input.userId === admin.userId) throw new DomainError("You can't suspend your own account.");
  await dbx.transaction(async (tx) => {
    const [target] = await tx.select({ role: user.role, banned: user.banned }).from(user).where(eq(user.id, input.userId)).for("update");
    if (!target) throw new DomainError("That user does not exist.");
    if (target.role === "admin") throw new DomainError("Remove platform admin rights before suspending this account.");
    if (target.banned) throw new DomainError("That account is already suspended.");
    await tx.update(user).set({ banned: true, banReason: input.reason, banExpires: null }).where(eq(user.id, input.userId));
    const ended = await tx.delete(session).where(eq(session.userId, input.userId)).returning({ id: session.id });
    await writeAudit(tx, {
      organizationId: null,
      actor: { type: "platform_admin", userId: admin.userId },
      action: "user.suspended",
      entityType: "user",
      entityId: input.userId,
      metadata: { reason: input.reason, sessionsEnded: ended.length },
      ...meta,
    });
  });
}

export async function reactivateUser(
  dbx: Database,
  admin: PlatformAdminContext,
  input: { userId: string; reason: string },
  meta: Meta = {},
) {
  assertAdmin(admin);
  await dbx.transaction(async (tx) => {
    const [row] = await tx
      .update(user)
      .set({ banned: false, banReason: null, banExpires: null })
      .where(and(eq(user.id, input.userId), eq(user.banned, true)))
      .returning({ id: user.id });
    if (!row) throw new DomainError("That account is not suspended.");
    await writeAudit(tx, {
      organizationId: null,
      actor: { type: "platform_admin", userId: admin.userId },
      action: "user.reactivated",
      entityType: "user",
      entityId: input.userId,
      metadata: { reason: input.reason },
      ...meta,
    });
  });
}

/** Recent platform-admin actions (the support audit trail). */
export async function listAdminAudit(dbx: Database, admin: PlatformAdminContext) {
  assertAdmin(admin);
  const res = await dbx.execute<{ id: string; action: string; entity_type: string; entity_id: string | null; reason: string | null; actor: string | null; created_at: string }>(sql`
    select a.id, a.action, a.entity_type, a.entity_id, a.metadata->>'reason' as reason, u.name as actor, a.created_at
    from audit_logs a left join "user" u on u.id = a.actor_user_id
    where a.actor_type = 'platform_admin'
    order by a.created_at desc limit 50`);
  return res.rows;
}
