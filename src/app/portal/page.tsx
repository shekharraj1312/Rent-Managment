import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { MessageCircle, Phone, Wrench } from "lucide-react";
import { requirePageRenterContext } from "@/server/auth/session";
import { db } from "@/server/db";
import { listMyInvoices, listMyTenancies, type PortalTenancy } from "@/features/portal/service";
import { PortalInvoiceList } from "@/features/portal/invoice-row";
import { TenancyStatusBadge } from "@/features/tenancies/tenancy-status-badge";
import { EmptyState, LoadingState } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatInr } from "@/lib/money";
import { formatBusinessDate, todayIST } from "@/lib/business-dates";
import { formatIndianMobile } from "@/lib/phone";
import { whatsappShareUrl } from "@/lib/whatsapp";

export const metadata: Metadata = { title: "My rentals" };

export default function PortalHome({ searchParams }: PageProps<"/portal">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <Home searchParams={searchParams} />
    </Suspense>
  );
}

async function Home({ searchParams }: Pick<PageProps<"/portal">, "searchParams">) {
  const ctx = await requirePageRenterContext();
  const { invoices: view } = await searchParams;
  const showAll = view === "all";
  const today = todayIST();
  const [tenancies, invoices] = await Promise.all([listMyTenancies(db, ctx, { today }), listMyInvoices(db, ctx, { view: showAll ? "all" : "unpaid" })]);
  const live = tenancies.filter((t) => t.live);
  const past = tenancies.filter((t) => !t.live);
  const firstName = ctx.links[0]?.renterName.split(" ")[0] ?? "";

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Namaste{firstName ? ` ${firstName}` : ""}</h1>
        <p className="text-muted-foreground">Your rent, invoices and receipts.</p>
      </div>
      {tenancies.length === 0 && <EmptyState title="No rentals to show yet" description="Your landlord hasn't started your tenancy in RentEase yet." />}
      {live.map((t) => (
        <TenancyCard key={t.id} t={t} today={today} />
      ))}
      {tenancies.length > 0 && (
        <section aria-labelledby="invoices-heading" className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="invoices-heading" className="text-lg font-semibold">
              {showAll ? "All invoices" : "To pay"}
            </h2>
            <Link href={showAll ? "/portal" : "/portal?invoices=all"} className="text-primary text-sm hover:underline">
              {showAll ? "Show unpaid only" : "All invoices"}
            </Link>
          </div>
          {invoices.length === 0 ? (
            <p className="text-muted-foreground bg-card rounded-xl border px-4 py-6 text-center text-sm">{showAll ? "No invoices yet." : "Nothing to pay right now."}</p>
          ) : (
            <PortalInvoiceList rows={invoices} today={today} />
          )}
          <p className="text-muted-foreground text-sm">Pay your landlord the usual way (UPI, cash or bank). Your receipt appears here once they record it.</p>
        </section>
      )}
      {past.length > 0 && (
        <section aria-labelledby="past-heading" className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <h2 id="past-heading" className="text-lg font-semibold">
            Past rentals
          </h2>
          {past.map((t) => (
            <TenancyCard key={t.id} t={t} today={today} />
          ))}
        </section>
      )}
    </div>
  );
}

function TenancyCard({ t, today }: { t: PortalTenancy; today: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2" className="flex flex-wrap items-center gap-2">
          <span className="break-words">
            {t.propertyName} · {t.unitName}
          </span>
          <TenancyStatusBadge tenancy={t} today={today} />
        </CardTitle>
        <p className="text-muted-foreground text-sm break-words">
          {t.organizationName}
          {t.addressLine ? ` · ${t.addressLine}` : ""}
          {t.city ? `, ${t.city}` : ""}
        </p>
      </CardHeader>
      <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">{t.live ? "You owe" : "Still owed"}</dt>
            <dd className={t.overduePaise > 0n ? "text-destructive text-lg font-semibold tabular-nums" : "text-lg font-semibold tabular-nums"} data-testid="portal-owed">
              {formatInr(t.owedPaise)}
            </dd>
            {t.overduePaise > 0n && <dd className="text-destructive text-xs">{formatInr(t.overduePaise)} overdue</dd>}
          </div>
          {t.live && (
            <div>
              <dt className="text-muted-foreground">Next due</dt>
              <dd>{t.nextDue ? formatBusinessDate(t.nextDue) : "—"}</dd>
            </div>
          )}
          <div>
            <dt className="text-muted-foreground">Monthly rent</dt>
            <dd className="tabular-nums">{t.rentNowPaise != null ? formatInr(t.rentNowPaise) : "—"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Deposit held</dt>
            <dd className="tabular-nums">{formatInr(t.depositHeldPaise)}</dd>
          </div>
          {t.creditPaise > 0n && (
            <div>
              <dt className="text-muted-foreground">Paid in advance</dt>
              <dd className="tabular-nums">{formatInr(t.creditPaise)}</dd>
            </div>
          )}
          <div>
            <dt className="text-muted-foreground">Since</dt>
            <dd>
              {formatBusinessDate(t.startDate)}
              {t.movedOutOn ? ` – ${formatBusinessDate(t.movedOutOn)}` : t.endDate ? ` (agreement to ${formatBusinessDate(t.endDate)})` : ""}
            </dd>
          </div>
        </dl>
        {t.live && (
          <div className="flex flex-wrap gap-2">
            {(t.status === "active" || t.status === "notice_given") && (
              <Button asChild size="sm">
                <Link href={`/portal/maintenance/new?tenancyId=${t.id}`}>
                  <Wrench aria-hidden /> Request a repair
                </Link>
              </Button>
            )}
            {t.landlordPhone && (
              <>
                <Button asChild size="sm" variant="outline">
                  <a href={`tel:${t.landlordPhone}`}>
                    <Phone aria-hidden /> Call {t.landlordName ?? "landlord"}
                  </a>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <a href={whatsappShareUrl(`Namaste, this is about ${t.propertyName} · ${t.unitName}.`, t.landlordPhone)} target="_blank" rel="noopener noreferrer">
                    <MessageCircle aria-hidden /> WhatsApp
                  </a>
                </Button>
              </>
            )}
          </div>
        )}
        {t.live && t.landlordPhone && <p className="text-muted-foreground text-xs">Landlord: {formatIndianMobile(t.landlordPhone)}</p>}
      </CardContent>
    </Card>
  );
}
