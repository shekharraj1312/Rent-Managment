import { db } from "@/server/db";
import { requireOrgContext } from "@/server/auth/session";
import { getReceipt } from "@/features/payments/service";
import { renderReceiptPdf } from "@/server/pdf/receipt";
import { uuidParam } from "@/lib/validation";
import { logger } from "@/server/logger";

/** Receipt PDF, for signed-in members who can see the payment. Never cached or public. */
export async function GET(_req: Request, { params }: RouteContext<"/api/receipts/[receiptId]/pdf">) {
  const { receiptId } = await params;
  if (!uuidParam.safeParse(receiptId).success) return new Response("Not found", { status: 404 });
  let receipt;
  try {
    const ctx = await requireOrgContext("payment:read");
    receipt = await getReceipt(db, ctx, receiptId);
  } catch {
    // Signed out, wrong organization, or missing: the same answer for all three.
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
    logger.error("receipt_pdf_failed", { receiptId, error: err instanceof Error ? err.message : String(err) });
    return new Response("Could not create the PDF. Try again.", { status: 500 });
  }
}
