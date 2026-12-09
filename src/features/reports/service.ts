import "server-only";
import { eq, sql, type SQL } from "drizzle-orm";
import { organizationSettings } from "@/db/schema";
import type { DbOrTx } from "@/server/db";
import { requirePermission, type OrgContext } from "@/server/permissions/context";
import { isPropertyScoped } from "@/server/permissions/property-scope";
import { todayIST, type BusinessDate } from "@/lib/business-dates";
import { formatInr } from "@/lib/money";
import { PAYMENT_METHOD_LABELS } from "@/features/invoices/status";
import { EXPENSE_CATEGORY_LABELS } from "@/features/expenses/categories";
import { REPORTS, type ReportColumn, type ReportResult, type ReportRow, type ReportType } from "./definitions";
import type { ReportQuery } from "./validation";

/*
 * Organization reports (manifest §5.12). Every query filters by the caller's
 * organization and, for property managers, by their assigned properties.
 * Money stays in paise (bigint) until it is formatted.
 */

const MAX_ROWS = 5000;

/** `true`, or the property-manager assignment check for a property id column/expression. */
function scope(ctx: OrgContext, propertyIdExpr: SQL): SQL {
  if (!isPropertyScoped(ctx)) return sql`true`;
  return sql`exists (select 1 from property_assignments pa where pa.property_id = ${propertyIdExpr} and pa.member_id = ${ctx.memberId} and pa.organization_id = ${ctx.organizationId})`;
}

function propertyFilter(q: ReportQuery, col: SQL): SQL {
  return q.propertyId ? sql`${col} = ${q.propertyId}::uuid` : sql`true`;
}

async function defaultFrom(dbx: DbOrTx, ctx: OrgContext, today: BusinessDate): Promise<BusinessDate> {
  const [s] = await dbx
    .select({ fy: organizationSettings.financialYearStartMonth })
    .from(organizationSettings)
    .where(eq(organizationSettings.organizationId, ctx.organizationId))
    .limit(1);
  const fy = s?.fy ?? 4;
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const year = m >= fy ? y : y - 1;
  return `${year}-${String(fy).padStart(2, "0")}-01`;
}

/** The effective period: the financial year to date unless given. */
export async function reportPeriod(dbx: DbOrTx, ctx: OrgContext, q: ReportQuery, today = todayIST()) {
  const to = q.to ?? today;
  const from = q.from ?? (await defaultFrom(dbx, ctx, today));
  return { from, to };
}

const big = (v: unknown) => BigInt((v as string | number | null) ?? 0);

function sumCols(rows: ReportRow[], keys: string[], label: Record<string, string>): ReportRow {
  const t: ReportRow = { ...label };
  for (const k of keys) t[k] = rows.reduce((a, r) => a + big(r[k]), 0n);
  return t;
}

export async function runReport(dbx: DbOrTx, ctx: OrgContext, type: ReportType, q: ReportQuery, opts: { today?: BusinessDate } = {}): Promise<ReportResult> {
  requirePermission(ctx, "report:read");
  const today = opts.today ?? todayIST();
  const { from, to } = await reportPeriod(dbx, ctx, q, today);
  const org = ctx.organizationId;
  const base = { type, title: REPORTS[type].title, generatedAt: new Date(), from: REPORTS[type].dated ? from : null, to: REPORTS[type].dated ? to : null };

  switch (type) {
    case "collection": {
      // Months in the period; billed = invoices due that month (not void); collected = recorded payments, excluding deposit-funded ones.
      const res = await dbx.execute<{ month: string; billed: string; collected: string; payments: number }>(sql`
        with months as (
          select generate_series(date_trunc('month', ${from}::date), date_trunc('month', ${to}::date), interval '1 month')::date as m
        )
        select to_char(m.m, 'YYYY-MM') as month,
          coalesce((select sum(i.total_paise) from rent_invoices i
            where i.organization_id = ${org} and i.status not in ('void','draft')
              and i.due_date >= greatest(m.m, ${from}::date) and i.due_date <= least((m.m + interval '1 month - 1 day')::date, ${to}::date)
              and ${propertyFilter(q, sql`i.property_id`)} and ${scope(ctx, sql`i.property_id`)}), 0)::text as billed,
          coalesce((select sum(p.amount_paise) from payments p
            where p.organization_id = ${org} and p.status = 'recorded' and p.method <> 'deposit'
              and p.paid_on >= greatest(m.m, ${from}::date) and p.paid_on <= least((m.m + interval '1 month - 1 day')::date, ${to}::date)
              and ${propertyFilter(q, sql`p.property_id`)} and ${scope(ctx, sql`p.property_id`)}), 0)::text as collected,
          (select count(*) from payments p
            where p.organization_id = ${org} and p.status = 'recorded' and p.method <> 'deposit'
              and p.paid_on >= greatest(m.m, ${from}::date) and p.paid_on <= least((m.m + interval '1 month - 1 day')::date, ${to}::date)
              and ${propertyFilter(q, sql`p.property_id`)} and ${scope(ctx, sql`p.property_id`)})::int as payments
        from months m order by m.m
        limit 240`);
      const rows: ReportRow[] = res.rows.map((r) => ({ month: r.month, billed: big(r.billed), collected: big(r.collected), payments: r.payments }));
      const columns: ReportColumn[] = [
        { key: "month", label: "Month", kind: "text" },
        { key: "billed", label: "Rent billed", kind: "money" },
        { key: "collected", label: "Collected", kind: "money" },
        { key: "payments", label: "Payments", kind: "int" },
      ];
      return { ...base, columns, rows, totals: { ...sumCols(rows, ["billed", "collected"], { month: "Total" }), payments: rows.reduce((a, r) => a + Number(r.payments), 0) }, note: "Collected excludes rent settled from deposits and reversed payments." };
    }

    case "outstanding": {
      const res = await dbx.execute<{ number: string; renter: string | null; property: string; unit: string; due_date: string; balance: string; days_overdue: number }>(sql`
        select i.number, (select r.full_name from tenancy_renters tr join renters r on r.id = tr.renter_id
                            where tr.tenancy_id = i.tenancy_id and tr.is_primary limit 1) as renter,
          p.name as property, u.name as unit, i.due_date::text,
          (i.total_paise - i.amount_paid_paise)::text as balance,
          greatest(0, ${today}::date - (i.due_date + i.grace_days))::int as days_overdue
        from rent_invoices i
        join properties p on p.id = i.property_id
        join property_units u on u.id = i.unit_id
        where i.organization_id = ${org} and i.status in ('open','partially_paid')
          and i.due_date between ${from}::date and ${to}::date
          and ${propertyFilter(q, sql`i.property_id`)} and ${scope(ctx, sql`i.property_id`)}
        order by i.due_date, i.number
        limit ${MAX_ROWS}`);
      const rows: ReportRow[] = res.rows.map((r) => ({ ...r, balance: big(r.balance) }));
      const overdue = rows.filter((r) => Number(r.days_overdue) > 0).reduce((a, r) => a + big(r.balance), 0n);
      return {
        ...base,
        columns: [
          { key: "number", label: "Invoice", kind: "text" },
          { key: "renter", label: "Renter", kind: "text" },
          { key: "property", label: "Property", kind: "text" },
          { key: "unit", label: "Unit", kind: "text" },
          { key: "due_date", label: "Due", kind: "date" },
          { key: "days_overdue", label: "Days overdue", kind: "int" },
          { key: "balance", label: "Balance", kind: "money" },
        ],
        rows,
        totals: { number: "Total", balance: rows.reduce((a, r) => a + big(r.balance), 0n) },
        note: `Overdue (past due date and grace days, as of today): ${formatInr(overdue)}.`,
      };
    }

    case "occupancy": {
      const res = await dbx.execute<{ property: string; units: number; occupied: number; reserved: number; vacant: number; other: number }>(sql`
        select p.name as property,
          count(u.id) filter (where u.status <> 'inactive')::int as units,
          count(u.id) filter (where u.status = 'occupied')::int as occupied,
          count(u.id) filter (where u.status = 'reserved')::int as reserved,
          count(u.id) filter (where u.status = 'vacant')::int as vacant,
          count(u.id) filter (where u.status = 'maintenance')::int as other
        from properties p
        left join property_units u on u.property_id = p.id and u.organization_id = p.organization_id
        where p.organization_id = ${org} and p.status = 'active'
          and ${propertyFilter(q, sql`p.id`)} and ${scope(ctx, sql`p.id`)}
        group by p.id, p.name order by lower(p.name)
        limit ${MAX_ROWS}`);
      const pct = (o: number, n: number) => (n ? Math.round((o / n) * 1000) / 10 : 0);
      const rows: ReportRow[] = res.rows.map((r) => ({ ...r, rate: pct(r.occupied, r.units) }));
      const t = { units: 0, occupied: 0, reserved: 0, vacant: 0, other: 0 };
      for (const r of res.rows) for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] += r[k];
      return {
        ...base,
        columns: [
          { key: "property", label: "Property", kind: "text" },
          { key: "units", label: "Units", kind: "int" },
          { key: "occupied", label: "Occupied", kind: "int" },
          { key: "reserved", label: "Reserved", kind: "int" },
          { key: "vacant", label: "Vacant", kind: "int" },
          { key: "other", label: "Under maintenance", kind: "int" },
          { key: "rate", label: "Occupancy", kind: "percent" },
        ],
        rows,
        totals: { property: "Total", ...t, rate: pct(t.occupied, t.units) },
        note: "As of today. Inactive units are not counted.",
      };
    }

    case "property-pnl": {
      const res = await dbx.execute<{ property: string; rent: string; expenses: string }>(sql`
        select p.name as property,
          coalesce((select sum(x.amount_paise) from payments x where x.organization_id = ${org} and x.property_id = p.id
            and x.status = 'recorded' and x.method <> 'deposit' and x.paid_on between ${from}::date and ${to}::date), 0)::text as rent,
          coalesce((select sum(e.amount_paise) from expenses e where e.organization_id = ${org} and e.property_id = p.id
            and e.status = 'recorded' and e.expense_date between ${from}::date and ${to}::date), 0)::text as expenses
        from properties p
        where p.organization_id = ${org} and ${propertyFilter(q, sql`p.id`)} and ${scope(ctx, sql`p.id`)}
        order by lower(p.name)
        limit ${MAX_ROWS}`);
      const rows: ReportRow[] = res.rows
        .map((r) => ({ property: r.property, rent: big(r.rent), expenses: big(r.expenses), net: big(r.rent) - big(r.expenses) }))
        .filter((r) => r.rent !== 0n || r.expenses !== 0n);
      return {
        ...base,
        columns: [
          { key: "property", label: "Property", kind: "text" },
          { key: "rent", label: "Rent collected", kind: "money" },
          { key: "expenses", label: "Expenses", kind: "money" },
          { key: "net", label: "Net cash flow", kind: "money" },
        ],
        rows,
        totals: sumCols(rows, ["rent", "expenses", "net"], { property: "Total" }),
        note: "Cash basis. Security deposits are held for renters, not income, and are excluded (see the deposit report).",
      };
    }

    case "payment-methods": {
      const res = await dbx.execute<{ method: string; payments: number; amount: string }>(sql`
        select p.method::text as method, count(*)::int as payments, sum(p.amount_paise)::text as amount
        from payments p
        where p.organization_id = ${org} and p.status = 'recorded' and p.paid_on between ${from}::date and ${to}::date
          and ${propertyFilter(q, sql`p.property_id`)} and ${scope(ctx, sql`p.property_id`)}
        group by p.method order by sum(p.amount_paise) desc`);
      const total = res.rows.reduce((a, r) => a + big(r.amount), 0n);
      const rows: ReportRow[] = res.rows.map((r) => ({
        method: PAYMENT_METHOD_LABELS[r.method as keyof typeof PAYMENT_METHOD_LABELS] ?? r.method,
        payments: r.payments,
        amount: big(r.amount),
        share: total ? Math.round(Number((big(r.amount) * 1000n) / total)) / 10 : 0,
      }));
      return {
        ...base,
        columns: [
          { key: "method", label: "Method", kind: "text" },
          { key: "payments", label: "Payments", kind: "int" },
          { key: "amount", label: "Amount", kind: "money" },
          { key: "share", label: "Share", kind: "percent" },
        ],
        rows,
        totals: { method: "Total", payments: res.rows.reduce((a, r) => a + r.payments, 0), amount: total, share: total ? 100 : 0 },
        note: "Reversed payments are excluded.",
      };
    }

    case "expiries": {
      const res = await dbx.execute<{ renter: string | null; property: string; unit: string; status: string; start_date: string; ends_on: string; rent: string | null; notice: string | null }>(sql`
        select (select r.full_name from tenancy_renters tr join renters r on r.id = tr.renter_id where tr.tenancy_id = t.id and tr.is_primary limit 1) as renter,
          p.name as property, u.name as unit, t.status::text as status, t.start_date::text,
          coalesce(t.moved_out_on, t.end_date)::text as ends_on,
          (select th.rent_paise from tenancy_terms_history th where th.tenancy_id = t.id and th.effective_from <= ${today}::date
             order by th.effective_from desc limit 1)::text as rent,
          t.notice_given_on::text as notice
        from tenancies t
        join properties p on p.id = t.property_id
        join property_units u on u.id = t.unit_id
        where t.organization_id = ${org}
          and t.status in ('active','notice_given','scheduled','expired','moved_out')
          and coalesce(t.moved_out_on, t.end_date) between ${from}::date and ${to}::date
          and ${propertyFilter(q, sql`t.property_id`)} and ${scope(ctx, sql`t.property_id`)}
        order by coalesce(t.moved_out_on, t.end_date)
        limit ${MAX_ROWS}`);
      const STATUS: Record<string, string> = { active: "Active — renew or record notice", notice_given: "Notice given", scheduled: "Upcoming", expired: "Expired", moved_out: "Moved out" };
      const rows: ReportRow[] = res.rows.map((r) => ({ ...r, status: STATUS[r.status] ?? r.status, rent: r.rent == null ? null : big(r.rent) }));
      return {
        ...base,
        columns: [
          { key: "renter", label: "Renter", kind: "text" },
          { key: "property", label: "Property", kind: "text" },
          { key: "unit", label: "Unit", kind: "text" },
          { key: "start_date", label: "Started", kind: "date" },
          { key: "ends_on", label: "Ends / moved out", kind: "date" },
          { key: "status", label: "Status", kind: "text" },
          { key: "notice", label: "Notice given", kind: "date" },
          { key: "rent", label: "Monthly rent", kind: "money" },
        ],
        rows,
      };
    }

    case "expenses": {
      const res = await dbx.execute<{ category: string; entries: number; amount: string }>(sql`
        select e.category::text as category, count(*)::int as entries, sum(e.amount_paise)::text as amount
        from expenses e
        where e.organization_id = ${org} and e.status = 'recorded' and e.expense_date between ${from}::date and ${to}::date
          and ${propertyFilter(q, sql`e.property_id`)} and ${scope(ctx, sql`e.property_id`)}
        group by e.category order by sum(e.amount_paise) desc`);
      const rows: ReportRow[] = res.rows.map((r) => ({
        category: EXPENSE_CATEGORY_LABELS[r.category as keyof typeof EXPENSE_CATEGORY_LABELS] ?? r.category,
        entries: r.entries,
        amount: big(r.amount),
      }));
      return {
        ...base,
        columns: [
          { key: "category", label: "Category", kind: "text" },
          { key: "entries", label: "Entries", kind: "int" },
          { key: "amount", label: "Amount", kind: "money" },
        ],
        rows,
        totals: { category: "Total", entries: res.rows.reduce((a, r) => a + r.entries, 0), amount: rows.reduce((a, r) => a + big(r.amount), 0n) },
        note: "Voided expenses are excluded.",
      };
    }

    case "deposits": {
      const res = await dbx.execute<{ renter: string | null; property: string; unit: string; status: string; agreed: string; received: string; deducted: string; refunded: string; adjusted: string; held: string }>(sql`
        select (select r.full_name from tenancy_renters tr join renters r on r.id = tr.renter_id where tr.tenancy_id = t.id and tr.is_primary limit 1) as renter,
          p.name as property, u.name as unit, t.status::text as status, t.deposit_agreed_paise::text as agreed,
          coalesce(sum(d.amount_paise) filter (where d.kind = 'received' and d.occurred_on between ${from}::date and ${to}::date), 0)::text as received,
          coalesce(-sum(d.amount_paise) filter (where d.kind = 'deduction' and d.occurred_on between ${from}::date and ${to}::date), 0)::text as deducted,
          coalesce(-sum(d.amount_paise) filter (where d.kind = 'refund' and d.occurred_on between ${from}::date and ${to}::date), 0)::text as refunded,
          coalesce(sum(d.amount_paise) filter (where d.kind = 'adjustment' and d.occurred_on between ${from}::date and ${to}::date), 0)::text as adjusted,
          coalesce(sum(d.amount_paise) filter (where d.occurred_on <= ${to}::date), 0)::text as held
        from tenancies t
        join properties p on p.id = t.property_id
        join property_units u on u.id = t.unit_id
        join deposit_transactions d on d.tenancy_id = t.id and d.organization_id = t.organization_id
        where t.organization_id = ${org}
          and ${propertyFilter(q, sql`t.property_id`)} and ${scope(ctx, sql`t.property_id`)}
        group by t.id, p.name, u.name
        having coalesce(sum(d.amount_paise) filter (where d.occurred_on <= ${to}::date), 0) <> 0
            or count(*) filter (where d.occurred_on between ${from}::date and ${to}::date) > 0
        order by lower(p.name), lower(u.name)
        limit ${MAX_ROWS}`);
      const rows: ReportRow[] = res.rows.map((r) => ({
        renter: r.renter,
        property: r.property,
        unit: r.unit,
        status: r.status.replace("_", " "),
        agreed: big(r.agreed),
        received: big(r.received),
        deducted: big(r.deducted),
        refunded: big(r.refunded),
        adjusted: big(r.adjusted),
        held: big(r.held),
      }));
      return {
        ...base,
        columns: [
          { key: "renter", label: "Renter", kind: "text" },
          { key: "property", label: "Property", kind: "text" },
          { key: "unit", label: "Unit", kind: "text" },
          { key: "status", label: "Tenancy", kind: "text" },
          { key: "agreed", label: "Agreed", kind: "money" },
          { key: "received", label: "Received", kind: "money" },
          { key: "deducted", label: "Deducted", kind: "money" },
          { key: "refunded", label: "Refunded", kind: "money" },
          { key: "adjusted", label: "Adjusted", kind: "money" },
          { key: "held", label: "Held at period end", kind: "money" },
        ],
        rows,
        totals: sumCols(rows, ["received", "deducted", "refunded", "adjusted", "held"], { renter: "Total" }),
        note: "Deposits held are owed back to renters (a liability), not income. Received, deducted, refunded and adjusted cover the period; held is the balance at the period end.",
      };
    }
  }
}

/* ------------------------------------------------------------------ */
/* CSV                                                                 */
/* ------------------------------------------------------------------ */

const paiseToRupees = (p: bigint) => {
  const neg = p < 0n;
  const v = neg ? -p : p;
  return `${neg ? "-" : ""}${v / 100n}.${String(v % 100n).padStart(2, "0")}`;
};

/** Spreadsheet-safe cell: quoted, and text starting with = + - @ (or tab/CR) is prefixed with ' (CSV injection). */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replaceAll('"', '""')}"` : s;
}

export function reportToCsv(r: ReportResult): string {
  const lines: string[] = [];
  const fmt = (kind: string, v: unknown) => (v == null ? "" : kind === "money" ? paiseToRupees(BigInt(v as bigint)) : v);
  lines.push([csvCell(r.title)].join(","));
  if (r.from && r.to) lines.push([csvCell("Period"), csvCell(`${r.from} to ${r.to}`)].join(","));
  lines.push([csvCell("Generated"), csvCell(r.generatedAt.toISOString())].join(","));
  lines.push("");
  lines.push(r.columns.map((c) => csvCell(c.kind === "money" ? `${c.label} (INR)` : c.label)).join(","));
  for (const row of [...r.rows, ...(r.totals ? [r.totals] : [])]) lines.push(r.columns.map((c) => csvCell(fmt(c.kind, row[c.key]))).join(","));
  return "﻿" + lines.join("\r\n") + "\r\n";
}

