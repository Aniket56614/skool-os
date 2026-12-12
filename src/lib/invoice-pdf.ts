import "server-only";

import { jsPDF } from "jspdf";
import { format } from "date-fns";
import type { Invoice, School } from "@prisma/client";
import { PLAN_LABELS } from "@/lib/plans";
import { invoiceTax } from "@/lib/invoice-tax";
import type { Settings } from "@/lib/platform-settings";
import { manualPayDetails } from "@/lib/invoice-pay-details";

type InvoiceSchool = Pick<School, "name" | "address" | "city" | "state" | "pincode" | "gstin" | "email" | "phone">;

/** "INR 12,345.00" — the built-in PDF fonts have no rupee sign. */
function money(n: number) {
  return `INR ${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const day = (d: Date) => format(d, "d MMM yyyy");

/**
 * The invoice as a one-page A4 PDF: seller and buyer with their GSTINs, the
 * subscription line, and CGST + SGST or IGST. A "TAX INVOICE" when the seller
 * has a GSTIN, else a plain invoice.
 */
export function buildInvoicePdf(invoice: Invoice, school: InvoiceSchool, settings: Settings, options: { payOnline?: boolean } = {}): Buffer {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const M = 48;
  const muted = () => doc.setTextColor(110, 116, 128);
  const ink = () => doc.setTextColor(17, 24, 39);
  const tax = invoiceTax(Number(invoice.amount), Number(invoice.gstRate), { gstin: settings.businessGstin, state: settings.businessState }, school);

  // Header: seller on the left, invoice details on the right.
  ink();
  doc.setFont("helvetica", "bold").setFontSize(16);
  doc.text(settings.businessName || "Skool OS", M, 64);
  doc.setFont("helvetica", "normal").setFontSize(9);
  muted();
  let y = 80;
  for (const line of doc.splitTextToSize(settings.businessAddress || "", 260) as string[]) {
    doc.text(line, M, y);
    y += 12;
  }
  if (settings.businessGstin) {
    doc.text(`GSTIN: ${settings.businessGstin}`, M, y);
    y += 12;
  }
  if (settings.businessState) doc.text(`State: ${settings.businessState}`, M, y);

  ink();
  doc.setFont("helvetica", "bold").setFontSize(18);
  doc.text(settings.businessGstin && tax.split !== "none" ? "TAX INVOICE" : "INVOICE", W - M, 64, { align: "right" });
  doc.setFont("helvetica", "normal").setFontSize(9);
  const meta: [string, string][] = [
    ["Invoice no.", invoice.number],
    ["Invoice date", day(invoice.createdAt)],
    ["Due date", day(invoice.dueDate)],
  ];
  if (invoice.status === "PAID" && invoice.paidAt) meta.push(["Paid on", day(invoice.paidAt)]);
  meta.forEach(([label, value], i) => {
    muted();
    doc.text(label, W - M - 150, 84 + i * 13);
    ink();
    doc.text(value, W - M, 84 + i * 13, { align: "right" });
  });

  // Bill to.
  y = 160;
  doc.setDrawColor(226, 232, 240).line(M, y - 14, W - M, y - 14);
  muted();
  doc.setFontSize(8).text("BILL TO", M, y);
  ink();
  doc.setFont("helvetica", "bold").setFontSize(11).text(school.name, M, y + 15);
  doc.setFont("helvetica", "normal").setFontSize(9);
  y += 29;
  const place = [school.city, school.state, school.pincode].filter(Boolean).join(", ");
  for (const line of [...(doc.splitTextToSize(school.address || "", 300) as string[]), place, school.gstin ? `GSTIN: ${school.gstin}` : ""].filter(Boolean)) {
    doc.text(line, M, y);
    y += 12;
  }

  // The line item.
  y = Math.max(y + 18, 250);
  doc.setFillColor(241, 245, 249).rect(M, y, W - 2 * M, 22, "F");
  doc.setFont("helvetica", "bold").setFontSize(9);
  doc.text("Description", M + 10, y + 14);
  doc.text("Period", M + 270, y + 14);
  doc.text("Amount", W - M - 10, y + 14, { align: "right" });
  doc.setFont("helvetica", "normal");
  y += 40;
  doc.text(`${PLAN_LABELS[invoice.plan]} plan subscription (${invoice.cycle === "YEARLY" ? "yearly" : "monthly"})`, M + 10, y);
  doc.text(`${day(invoice.periodStart)} - ${day(invoice.periodEnd)}`, M + 270, y);
  doc.text(money(tax.taxable), W - M - 10, y, { align: "right" });
  y += 16;
  doc.setDrawColor(226, 232, 240).line(M, y, W - M, y);

  // Totals.
  const rows: [string, number][] = [["Taxable value", tax.taxable]];
  if (tax.split === "intra") {
    rows.push([`CGST @ ${tax.rate / 2}%`, tax.cgst], [`SGST @ ${tax.rate / 2}%`, tax.sgst]);
  } else if (tax.split === "inter") {
    rows.push([`IGST @ ${tax.rate}%`, tax.igst]);
  }
  y += 20;
  for (const [label, value] of rows) {
    muted();
    doc.text(label, W - M - 200, y);
    ink();
    doc.text(money(value), W - M - 10, y, { align: "right" });
    y += 15;
  }
  doc.line(W - M - 210, y - 6, W - M, y - 6);
  doc.setFont("helvetica", "bold").setFontSize(11);
  doc.text("Total", W - M - 200, y + 10);
  doc.text(money(tax.total), W - M - 10, y + 10, { align: "right" });

  // Status and notes.
  y += 50;
  doc.setFont("helvetica", "normal").setFontSize(9);
  if (invoice.status === "PAID") {
    doc.setTextColor(5, 122, 85);
    doc.setFont("helvetica", "bold").text(`PAID${invoice.paymentRef ? ` - ref. ${invoice.paymentRef}` : ""}`, M, y);
    doc.setFont("helvetica", "normal");
    y += 16;
  } else if (invoice.status === "VOID") {
    doc.setTextColor(190, 18, 60);
    doc.setFont("helvetica", "bold").text("VOID - this invoice has been cancelled.", M, y);
    doc.setFont("helvetica", "normal");
    y += 16;
  }
  ink();
  // How to pay, on invoices still to be paid.
  const payRows = invoice.status === "UNPAID" ? manualPayDetails(settings) : [];
  if (payRows.length || (invoice.status === "UNPAID" && options.payOnline)) {
    doc.setFillColor(248, 250, 252).setDrawColor(226, 232, 240);
    const boxH = 30 + payRows.length * 13 + (options.payOnline ? 14 : 0) + (payRows.length ? 14 : 0);
    doc.rect(M, y - 4, W - 2 * M, boxH, "FD");
    doc.setFont("helvetica", "bold").setFontSize(9).text("HOW TO PAY", M + 12, y + 12);
    doc.setFont("helvetica", "normal");
    let py = y + 28;
    if (options.payOnline) {
      doc.text("Online: in Skool OS, open Your plan and press Pay next to this invoice (UPI, card or net banking).", M + 12, py);
      py += 14;
    }
    for (const r of payRows) {
      muted();
      doc.text(r.label, M + 12, py);
      ink();
      doc.text(r.value, M + 110, py);
      py += 13;
    }
    if (payRows.length) {
      muted();
      doc.text(`Please quote ${invoice.number} as the payment reference.`, M + 12, py + 1);
      ink();
    }
    y += boxH + 14;
  }
  if (invoice.notes) {
    for (const line of doc.splitTextToSize(`Notes: ${invoice.notes}`, W - 2 * M) as string[]) {
      doc.text(line, M, y);
      y += 12;
    }
  }

  muted();
  doc.setFontSize(8).text("This is a computer-generated invoice and needs no signature.", M, doc.internal.pageSize.getHeight() - 40);

  return Buffer.from(doc.output("arraybuffer"));
}

export function invoiceFileName(invoice: Pick<Invoice, "number">) {
  return `${invoice.number}.pdf`;
}
