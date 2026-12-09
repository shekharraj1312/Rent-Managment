import { Suspense } from "react";
import type { Metadata } from "next";
import { requirePageOrgContext } from "@/server/auth/session";
import { can } from "@/server/permissions/context";
import { db } from "@/server/db";
import { listPropertyOptions } from "@/features/properties/service";
import { listUnitOptions } from "@/features/units/service";
import { NewExpenseForm } from "@/features/expenses/expense-forms";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, LoadingState, NoAccess } from "@/components/feedback/states";
import { Card, CardContent } from "@/components/ui/card";
import { todayIST } from "@/lib/business-dates";
import { uuidParam } from "@/lib/validation";

export const metadata: Metadata = { title: "Add expense" };

export default function NewExpensePage({ searchParams }: PageProps<"/expenses/new">) {
  return (
    <div className="max-w-2xl">
      <PageHeader title="Add expense" back={{ href: "/expenses", label: "Expenses" }} />
      <Suspense fallback={<LoadingState />}>
        <NewExpense searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const id = (v: string | string[] | undefined) => (typeof v === "string" && uuidParam.safeParse(v).success ? v : undefined);

async function NewExpense({ searchParams }: Pick<PageProps<"/expenses/new">, "searchParams">) {
  const ctx = await requirePageOrgContext();
  if (!can(ctx, "expense:create")) return <NoAccess what="recording expenses" />;
  const sp = await searchParams;
  const [properties, units] = await Promise.all([listPropertyOptions(db, ctx), can(ctx, "unit:read") ? listUnitOptions(db, ctx) : []]);
  if (properties.length === 0) return <EmptyState title="No properties yet" description="Add a property first." />;
  return (
    <Card>
      <CardContent className="pt-6">
        <NewExpenseForm
          properties={properties}
          units={units.map((u) => ({ id: u.id, name: u.name, propertyId: u.propertyId }))}
          today={todayIST()}
          defaults={{ propertyId: id(sp.propertyId), unitId: id(sp.unitId), ticketId: id(sp.ticketId) }}
        />
      </CardContent>
    </Card>
  );
}
