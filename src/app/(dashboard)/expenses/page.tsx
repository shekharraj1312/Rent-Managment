import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { listExpenses } from "@/features/expenses/service";
import { listExpensesQuerySchema } from "@/features/expenses/validation";
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABELS } from "@/features/expenses/categories";
import { VoidExpense } from "@/features/expenses/expense-forms";
import { listPropertyOptions } from "@/features/properties/service";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { EmptyState, LoadingState, NoAccess } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { formatInr } from "@/lib/money";
import { formatBusinessDate } from "@/lib/business-dates";

export const metadata: Metadata = { title: "Expenses" };

export default function ExpensesPage({ searchParams }: PageProps<"/expenses">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <ExpenseList searchParams={searchParams} />
    </Suspense>
  );
}

async function ExpenseList({ searchParams }: Pick<PageProps<"/expenses">, "searchParams">) {
  const ctx = await requirePageOrgContext();
  if (!can(ctx, "expense:read")) return <NoAccess what="expenses" />;
  const query = listExpensesQuerySchema.parse(await searchParams);
  const [result, propertyOptions] = await Promise.all([listExpenses(db, ctx, query), listPropertyOptions(db, ctx, { includeArchived: true })]);
  const filtered = Boolean(query.propertyId || query.category || query.from || query.to);
  const canVoid = can(ctx, "expense:update");

  return (
    <div className="grid grid-cols-[minmax(0,1fr)]">
      <PageHeader
        title="Expenses"
        description="Money spent on your properties: repairs, taxes, society charges."
        actions={
          can(ctx, "expense:create") && (
            <Button asChild>
              <Link href="/expenses/new">
                <Plus aria-hidden /> Add expense
              </Link>
            </Button>
          )
        }
      />
      <form method="get" className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_auto_auto]" role="search" aria-label="Filter expenses">
        <NativeSelect name="propertyId" aria-label="Property" defaultValue={query.propertyId ?? ""}>
          <option value="">All properties</option>
          {propertyOptions.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="category" aria-label="Category" defaultValue={query.category ?? ""}>
          <option value="">All categories</option>
          {EXPENSE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {EXPENSE_CATEGORY_LABELS[c]}
            </option>
          ))}
        </NativeSelect>
        <Input name="from" type="date" aria-label="From date" defaultValue={query.from ?? ""} />
        <Input name="to" type="date" aria-label="To date" defaultValue={query.to ?? ""} />
        <Button type="submit" variant="secondary">
          Filter
        </Button>
      </form>
      <p className="mb-3 text-sm">
        <span className="text-muted-foreground">Total{filtered ? " for these filters" : ""}: </span>
        <strong className="tabular-nums" data-testid="expense-total">
          {formatInr(result.totalPaise)}
        </strong>
        <span className="text-muted-foreground"> · {result.total} entries</span>
        {" · "}
        <Link
          className="hover:underline"
          href={`/expenses?${new URLSearchParams(Object.entries({ ...query, page: undefined, showVoid: query.showVoid ? undefined : "1" }).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== ""))}`}
        >
          {query.showVoid ? "Hide voided" : "Show voided"}
        </Link>
      </p>
      {result.rows.length === 0 ? (
        <EmptyState title={filtered ? "No expenses match your filters" : "No expenses yet"} description={filtered ? undefined : "Record repairs, property tax and other costs to see your net income."} />
      ) : (
        <ul className="bg-card divide-y rounded-xl border">
          {result.rows.map((x) => (
            <li key={x.id}>
              <details className="group">
                <summary className="hover:bg-accent flex cursor-pointer list-none items-center gap-3 px-4 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {EXPENSE_CATEGORY_LABELS[x.category]}
                      {x.payee && <span className="text-muted-foreground font-normal"> · {x.payee}</span>}
                    </span>
                    <span className="text-muted-foreground block truncate text-sm">
                      {formatBusinessDate(x.expenseDate)} · {x.propertyName}
                      {x.unitName ? ` · ${x.unitName}` : ""}
                    </span>
                  </span>
                  <span className={x.status === "void" ? "text-muted-foreground font-medium tabular-nums line-through" : "font-medium tabular-nums"}>{formatInr(x.amountPaise)}</span>
                  {x.status === "void" && <Badge variant="destructive">Void</Badge>}
                </summary>
                <div className="grid gap-3 border-t px-4 py-3 text-sm">
                  <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
                    {x.description && (
                      <>
                        <dt className="text-muted-foreground">Notes</dt>
                        <dd className="break-words">{x.description}</dd>
                      </>
                    )}
                    {x.reference && (
                      <>
                        <dt className="text-muted-foreground">Reference</dt>
                        <dd className="break-words">{x.reference}</dd>
                      </>
                    )}
                    <dt className="text-muted-foreground">Recorded by</dt>
                    <dd>{x.recordedBy}</dd>
                    {x.maintenanceTicketId && (
                      <>
                        <dt className="text-muted-foreground">For</dt>
                        <dd>
                          <Link href={`/maintenance/${x.maintenanceTicketId}`} className="hover:underline">
                            Maintenance request
                          </Link>
                        </dd>
                      </>
                    )}
                    {x.status === "void" && (
                      <>
                        <dt className="text-muted-foreground">Voided</dt>
                        <dd className="break-words">{x.voidReason}</dd>
                      </>
                    )}
                  </dl>
                  {canVoid && x.status === "recorded" && <VoidExpense expenseId={x.id} />}
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
      <Pagination
        basePath="/expenses"
        params={{ propertyId: query.propertyId, category: query.category, from: query.from, to: query.to, showVoid: query.showVoid }}
        page={result.page}
        pageSize={result.pageSize}
        total={result.total}
      />
    </div>
  );
}
