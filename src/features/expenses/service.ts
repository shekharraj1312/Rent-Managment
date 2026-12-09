import "server-only";
import { orgTx } from "@/server/db/org-tx";
import { and, count, desc, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import { expenses, maintenanceTickets, properties, propertyUnits, user } from "@/db/schema";
import type { Database, DbOrTx } from "@/server/db";
import type { OrgContext } from "@/server/permissions/context";
import { requirePermission } from "@/server/permissions/context";
import { AccessDeniedError } from "@/server/permissions/errors";
import { propertyScopeCondition } from "@/server/permissions/property-scope";
import { writeAudit } from "@/server/audit/audit";
import { DomainError } from "@/server/actions";
import { todayIST, type BusinessDate } from "@/lib/business-dates";
import type { CreateExpenseData, ListExpensesQuery } from "./validation";

export const EXPENSE_PAGE_SIZE = 25;
type Meta = { ipAddress?: string | null; userAgent?: string | null };

function scoped(ctx: OrgContext, ...extra: (SQL | undefined)[]) {
  return and(eq(expenses.organizationId, ctx.organizationId), propertyScopeCondition(ctx, expenses.propertyId), ...extra);
}

export async function listExpenses(dbx: DbOrTx, ctx: OrgContext, query: ListExpensesQuery) {
  requirePermission(ctx, "expense:read");
  const where = scoped(
    ctx,
    query.propertyId ? eq(expenses.propertyId, query.propertyId) : undefined,
    query.category ? eq(expenses.category, query.category) : undefined,
    query.from ? gte(expenses.expenseDate, query.from) : undefined,
    query.to ? lte(expenses.expenseDate, query.to) : undefined,
    query.showVoid ? undefined : eq(expenses.status, "recorded"),
  );
  const [rows, [totals]] = await Promise.all([
    dbx
      .select({
        id: expenses.id,
        category: expenses.category,
        amountPaise: expenses.amountPaise,
        expenseDate: expenses.expenseDate,
        payee: expenses.payee,
        description: expenses.description,
        method: expenses.method,
        reference: expenses.reference,
        status: expenses.status,
        voidReason: expenses.voidReason,
        maintenanceTicketId: expenses.maintenanceTicketId,
        propertyName: properties.name,
        unitName: propertyUnits.name,
        recordedBy: user.name,
      })
      .from(expenses)
      .innerJoin(properties, eq(properties.id, expenses.propertyId))
      .leftJoin(propertyUnits, eq(propertyUnits.id, expenses.unitId))
      .innerJoin(user, eq(user.id, expenses.createdByUserId))
      .where(where)
      .orderBy(desc(expenses.expenseDate), desc(expenses.createdAt))
      .limit(EXPENSE_PAGE_SIZE)
      .offset((query.page - 1) * EXPENSE_PAGE_SIZE),
    dbx
      .select({ n: count(), total: sql<string>`coalesce(sum(${expenses.amountPaise}) filter (where ${expenses.status} = 'recorded'), 0)` })
      .from(expenses)
      .where(where),
  ]);
  return { rows, total: totals?.n ?? 0, totalPaise: BigInt(totals?.total ?? "0"), page: query.page, pageSize: EXPENSE_PAGE_SIZE };
}

/** Recorded expenses in a date range (dashboard, reports). */
export async function sumExpenses(dbx: DbOrTx, ctx: OrgContext, from: BusinessDate, to: BusinessDate) {
  requirePermission(ctx, "expense:read");
  const [r] = await dbx
    .select({ total: sql<string>`coalesce(sum(${expenses.amountPaise}), 0)` })
    .from(expenses)
    .where(scoped(ctx, eq(expenses.status, "recorded"), gte(expenses.expenseDate, from), lte(expenses.expenseDate, to)));
  return BigInt(r?.total ?? "0");
}

export async function createExpense(dbx: Database, ctx: OrgContext, input: CreateExpenseData, opts: Meta & { today?: BusinessDate } = {}) {
  requirePermission(ctx, "expense:create");
  const today = opts.today ?? todayIST();
  if (input.expenseDate > today) throw new DomainError("The expense date can't be in the future.");
  return orgTx(dbx, ctx, async (tx) => {
    const [p] = await tx
      .select({ id: properties.id })
      .from(properties)
      .where(and(eq(properties.organizationId, ctx.organizationId), eq(properties.id, input.propertyId), propertyScopeCondition(ctx, properties.id)))
      .limit(1);
    if (!p) throw new AccessDeniedError("property_not_accessible");
    if (input.unitId) {
      const [u] = await tx
        .select({ id: propertyUnits.id })
        .from(propertyUnits)
        .where(and(eq(propertyUnits.organizationId, ctx.organizationId), eq(propertyUnits.id, input.unitId), eq(propertyUnits.propertyId, p.id)))
        .limit(1);
      if (!u) throw new DomainError("That unit isn't in the chosen property.");
    }
    if (input.maintenanceTicketId) {
      const [t] = await tx
        .select({ id: maintenanceTickets.id })
        .from(maintenanceTickets)
        .where(and(eq(maintenanceTickets.organizationId, ctx.organizationId), eq(maintenanceTickets.id, input.maintenanceTicketId), eq(maintenanceTickets.propertyId, p.id)))
        .limit(1);
      if (!t) throw new DomainError("That repair request isn't for the chosen property.");
    }
    const [e] = await tx
      .insert(expenses)
      .values({
        organizationId: ctx.organizationId,
        propertyId: p.id,
        unitId: input.unitId ?? null,
        category: input.category,
        amountPaise: input.amount,
        expenseDate: input.expenseDate,
        payee: input.payee ?? null,
        description: input.description ?? null,
        method: input.method ?? null,
        reference: input.reference ?? null,
        maintenanceTicketId: input.maintenanceTicketId ?? null,
        createdByUserId: ctx.userId,
      })
      .returning({ id: expenses.id });
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "expense.recorded",
      entityType: "expense",
      entityId: e!.id,
      metadata: { amountPaise: input.amount.toString(), category: input.category, expenseDate: input.expenseDate },
      ipAddress: opts.ipAddress,
      userAgent: opts.userAgent,
    });
    return { expenseId: e!.id };
  });
}

/** Expenses are never edited or deleted: a mistake is voided with a reason and recorded again. */
export async function voidExpense(dbx: Database, ctx: OrgContext, input: { expenseId: string; reason: string }, meta: Meta = {}) {
  requirePermission(ctx, "expense:update");
  await orgTx(dbx, ctx, async (tx) => {
    const [e] = await tx.select().from(expenses).where(scoped(ctx, eq(expenses.id, input.expenseId))).for("update");
    if (!e) throw new AccessDeniedError("expense_not_accessible");
    if (e.status === "void") throw new DomainError("This expense is already void.");
    await tx
      .update(expenses)
      .set({ status: "void", voidReason: input.reason, voidedAt: new Date(), voidedByUserId: ctx.userId })
      .where(eq(expenses.id, e.id));
    await writeAudit(tx, {
      organizationId: ctx.organizationId,
      actor: { type: "user", userId: ctx.userId },
      action: "expense.voided",
      entityType: "expense",
      entityId: e.id,
      metadata: { amountPaise: e.amountPaise.toString(), reason: input.reason },
      ...meta,
    });
  });
}
