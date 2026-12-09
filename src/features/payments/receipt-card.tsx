import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { ReceiptSnapshot } from "@/db/schema";
import { amountInWords, formatInr } from "@/lib/money";
import { formatBusinessDate } from "@/lib/business-dates";
import { formatIndianMobile } from "@/lib/phone";

const TITLES = { full: "Rent receipt", partial: "Part-payment receipt", advance: "Advance receipt" } as const;

/** The receipt as issued (from its immutable snapshot). Shared by the landlord and renter views. */
export function ReceiptCard({ snapshot: s, cancelled }: { snapshot: ReceiptSnapshot; cancelled: boolean }) {
  const amount = BigInt(s.amountPaise);
  const credit = BigInt(s.creditPaise);
  return (
      <Card>
        <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-5 pt-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">{TITLES[s.coverage]}</h2>
            {cancelled ? <Badge variant="destructive">Cancelled</Badge> : <span className="text-muted-foreground text-sm">Issued {formatBusinessDate(s.issuedOn)}</span>}
          </div>
          <div className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <p className="text-muted-foreground">Received by</p>
              <p className="font-medium">{s.landlordName}</p>
              {s.organizationName !== s.landlordName && <p>{s.organizationName}</p>}
              <p>
                {s.landlordCity}
                {s.landlordPhone ? ` · ${formatIndianMobile(s.landlordPhone)}` : ""}
              </p>
              {s.landlordPan && <p>PAN {s.landlordPan}</p>}
            </div>
            <div>
              <p className="text-muted-foreground">Received from</p>
              <p className="font-medium">{s.renterName}</p>
              {s.renterPhone && <p>{formatIndianMobile(s.renterPhone)}</p>}
              <p>
                {s.propertyName} · {s.unitName}
              </p>
            </div>
          </div>
          <div className="bg-muted rounded-lg p-4">
            <p className="text-2xl font-semibold tabular-nums">{formatInr(amount)}</p>
            <p className="text-muted-foreground text-sm">{amountInWords(amount)}</p>
          </div>
          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">Paid on</dt>
              <dd>{formatBusinessDate(s.paidOn)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Method</dt>
              <dd>{s.method}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Reference</dt>
              <dd>{s.reference ?? "—"}</dd>
            </div>
          </dl>
          {(s.lines.length > 0 || credit > 0n) && (
            <table className="w-full text-sm">
              <caption className="text-muted-foreground mb-1 text-left">Applied to</caption>
              <tbody className="divide-y">
                {s.lines.map((l) => (
                  <tr key={l.invoiceNumber}>
                    <td className="py-2">
                      {l.invoiceNumber}
                      {l.period && <span className="text-muted-foreground"> · {l.period}</span>}
                    </td>
                    <td className="text-muted-foreground py-2">{l.settled ? "Paid in full" : "Part paid"}</td>
                    <td className="py-2 text-right tabular-nums">{formatInr(BigInt(l.amountPaise))}</td>
                  </tr>
                ))}
                {credit > 0n && (
                  <tr>
                    <td className="py-2" colSpan={2}>
                      Advance, kept for future rent
                    </td>
                    <td className="py-2 text-right tabular-nums">{formatInr(credit)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          <p className="text-muted-foreground text-xs">
            Recorded manually{s.recordedBy ? ` by ${s.recordedBy}` : ""} in RentEase. {cancelled && "This receipt was cancelled because the payment was reversed."}
          </p>
        </CardContent>
      </Card>
  );
}
