import { db } from "@/server/db";
import { requireRenterContext } from "@/server/auth/session";
import { getMyReceipt } from "@/features/portal/service";
import { renderReceiptPdf } from "@/server/pdf/receipt";
import { uuidParam } from "@/lib/validation";
import { logger } from "@/server/logger";

/** Receipt PDF for the renter it belongs to (portal). Never cached or public. */
export async function GET(_req: Request, { params }: RouteContext<"/api/portal/receipts/[receiptId]/pdf">) {
  const { receiptId } = await params;
  if (!uuidParam.safeParse(receiptId).success) return new Response("Not found", { status: 404 });
  let receipt;
  try {
    receipt = await getMyReceipt(db, await requireRenterContext(), receiptId);
  } catch {
    // Signed out, not their receipt, or missing: the same answer for all three.
    return new Response("Not found", { status: 404 });
  }
  try {
    const pdf = await renderReceiptPdf(receipt.snapshot, { cancelled: receipt.status === "cancelled" });
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${receipt.number.replaceAll("/", "-")}.pdf"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    logger.error("portal_receipt_pdf_failed", { receiptId, error: err instanceof Error ? err.message : String(err) });
    return new Response("Could not create the PDF. Try again.", { status: 500 });
  }
}
