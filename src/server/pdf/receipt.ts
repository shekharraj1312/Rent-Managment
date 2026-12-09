import "server-only";
import path from "node:path";
import PDFDocument from "pdfkit";
import type { ReceiptSnapshot } from "@/db/schema";
import { amountInWords, formatInr } from "@/lib/money";
import { formatBusinessDate } from "@/lib/business-dates";
import { formatDateTimeIN } from "@/lib/dates";
import { formatIndianMobile } from "@/lib/phone";

// DejaVu Sans has the ₹ sign, which PDF's built-in fonts don't (ADR-030). Licence beside the files.
const FONT_DIR = path.join(process.cwd(), "src/server/pdf/fonts");
const REGULAR = path.join(FONT_DIR, "DejaVuSans.ttf");
const BOLD = path.join(FONT_DIR, "DejaVuSans-Bold.ttf");

const COVERAGE_TITLE: Record<ReceiptSnapshot["coverage"], string> = {
  full: "Rent receipt",
  partial: "Rent receipt: part payment",
  advance: "Receipt: advance payment",
};

/**
 * Renders a receipt from its frozen snapshot only, so regenerating the PDF
 * can never change what it says (manifest §5.9).
 */
export function renderReceiptPdf(s: ReceiptSnapshot, opts: { cancelled: boolean }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 50, font: REGULAR, info: { Title: `Receipt ${s.number}`, Author: s.organizationName, Creator: "RentEase" } });
    doc.registerFont("regular", REGULAR);
    doc.registerFont("bold", BOLD);
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    const muted = "#555555";
    const label = (text: string) => doc.font("regular").fontSize(9).fillColor(muted).text(text.toUpperCase(), { characterSpacing: 0.5 });
    const value = (text: string, size = 11) => doc.font("regular").fontSize(size).fillColor("#111111").text(text);

    if (opts.cancelled) {
      doc.save().rotate(-30, { origin: [doc.page.width / 2, doc.page.height / 2] });
      doc.font("bold").fontSize(80).fillColor("#cc0000").opacity(0.15).text("CANCELLED", 0, doc.page.height / 2 - 40, { width: doc.page.width, align: "center" });
      doc.restore().opacity(1);
      doc.x = left;
      doc.y = doc.page.margins.top;
    }

    // Header
    doc.font("bold").fontSize(18).fillColor("#0f766e").text(COVERAGE_TITLE[s.coverage], left, doc.page.margins.top);
    doc.moveDown(0.2);
    doc.font("regular").fontSize(10).fillColor(muted).text(`Receipt no. ${s.number}   ·   Issued ${formatBusinessDate(s.issuedOn)}`);
    doc.moveDown(1);

    // Parties
    const top = doc.y;
    const col = width / 2 - 10;
    doc.x = left;
    label("Received by");
    value(s.landlordName);
    if (s.landlordName !== s.organizationName) value(s.organizationName, 10);
    value(s.landlordCity, 10);
    if (s.landlordPhone) value(formatIndianMobile(s.landlordPhone), 10);
    if (s.landlordPan) value(`PAN: ${s.landlordPan}`, 10);
    const leftBottom = doc.y;
    doc.y = top;
    doc.x = left + col + 20;
    label("Received from");
    const right = (text: string, size: number) => doc.font("regular").fontSize(size).fillColor("#111111").text(text, { width: col });
    right(s.renterName, 11);
    if (s.renterPhone) right(formatIndianMobile(s.renterPhone), 10);
    right(`${s.propertyName} · ${s.unitName}`, 10);
    doc.x = left;
    doc.y = Math.max(leftBottom, doc.y) + 18;

    // Amount
    doc.rect(left, doc.y, width, 62).fill("#f0fdfa");
    const boxTop = doc.y + 10;
    doc.font("regular").fontSize(9).fillColor(muted).text("AMOUNT RECEIVED", left + 12, boxTop);
    doc.font("bold").fontSize(20).fillColor("#111111").text(formatInr(BigInt(s.amountPaise), { alwaysPaise: false }), left + 12, boxTop + 12);
    doc.font("regular").fontSize(9).fillColor(muted).text(amountInWords(BigInt(s.amountPaise)), left + 12, boxTop + 38, { width: width - 24 });
    doc.x = left;
    doc.y = boxTop + 62;

    // Payment facts
    const facts: [string, string][] = [
      ["Paid on", formatBusinessDate(s.paidOn)],
      ["Method", s.method],
      ["Reference", s.reference ?? "—"],
    ];
    for (const [k, v] of facts) {
      const y = doc.y;
      doc.font("regular").fontSize(10).fillColor(muted).text(k, left, y, { width: 110 });
      doc.font("regular").fontSize(10).fillColor("#111111").text(v, left + 120, y, { width: width - 120 });
      doc.moveDown(0.3);
    }
    doc.moveDown(0.8);

    // What it paid for
    if (s.lines.length) {
      doc.font("bold").fontSize(11).fillColor("#111111").text("Applied to", left);
      doc.moveDown(0.3);
      for (const l of s.lines) {
        const y = doc.y;
        doc.font("regular").fontSize(10).fillColor("#111111").text(l.invoiceNumber, left, y, { width: 150 });
        doc.fillColor(muted).text(l.period ?? "Charge", left + 155, y, { width: 190 });
        doc.fillColor("#111111").text(formatInr(BigInt(l.amountPaise)), left + 350, y, { width: 80, align: "right" });
        doc.fillColor(l.settled ? "#15803d" : "#b45309").text(l.settled ? "Fully paid" : "Part paid", left + 440, y, { width: width - 440, align: "right" });
        doc.moveDown(0.4);
      }
    }
    if (BigInt(s.creditPaise) > 0n) {
      doc.moveDown(0.3);
      doc.font("regular").fontSize(10).fillColor("#111111").text(`${formatInr(BigInt(s.creditPaise))} kept as advance for future rent.`, left);
    }

    // Footer
    doc.moveDown(2);
    doc.font("regular").fontSize(8).fillColor(muted);
    doc.text(
      `Payment recorded manually${s.recordedBy ? ` by ${s.recordedBy}` : ""} on ${formatDateTimeIN(s.recordedAt)}. This receipt confirms money received by the landlord; it is not a tax invoice.`,
      left,
      undefined,
      { width },
    );
    if (opts.cancelled) doc.fillColor("#cc0000").text("This receipt was cancelled because the payment was reversed.", { width });
    doc.text("Generated with RentEase.", { width });
    doc.end();
  });
}
