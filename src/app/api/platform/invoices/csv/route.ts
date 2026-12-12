import { NextResponse } from "next/server";
import { format } from "date-fns";
import { prisma } from "@/lib/db";
import { authorizeRoute } from "@/lib/auth/guard";
import { toCsv } from "@/lib/import";
import { invoiceTax } from "@/lib/invoice-tax";
import { getPlatformSettings } from "@/lib/platform-settings";
import { PLAN_LABELS } from "@/lib/plans";

export const dynamic = "force-dynamic";

const STATUS = { UNPAID: "Unpaid", PAID: "Paid", VOID: "Void" } as const;

/** Every invoice as a spreadsheet for accounts, with the GST split as printed on the PDF. */
export async function GET() {
  const auth = await authorizeRoute("platform.billing");
  if (!auth.ok) return auth.response;

  const [invoices, settings] = await Promise.all([
    prisma.invoice.findMany({ orderBy: { createdAt: "desc" }, include: { school: { select: { name: true, state: true, gstin: true } } } }),
    getPlatformSettings(),
  ]);
  const day = (d: Date | null) => (d ? format(d, "yyyy-MM-dd") : "");
  const header = [
    "Invoice",
    "Date",
    "School",
    "School GSTIN",
    "Plan",
    "Cycle",
    "Period from",
    "Period to",
    "Taxable value",
    "GST rate %",
    "CGST",
    "SGST",
    "IGST",
    "Total",
    "Status",
    "Due",
    "Paid on",
    "Payment reference",
    "Raised automatically",
  ];
  const rows = invoices.map((inv) => {
    const tax = invoiceTax(Number(inv.amount), Number(inv.gstRate), { gstin: settings.businessGstin, state: settings.businessState }, inv.school);
    return [
      inv.number,
      day(inv.createdAt),
      inv.school.name,
      inv.school.gstin ?? "",
      PLAN_LABELS[inv.plan],
      inv.cycle === "YEARLY" ? "Yearly" : "Monthly",
      day(inv.periodStart),
      day(inv.periodEnd),
      tax.taxable.toFixed(2),
      tax.rate,
      tax.cgst.toFixed(2),
      tax.sgst.toFixed(2),
      tax.igst.toFixed(2),
      tax.total.toFixed(2),
      STATUS[inv.status],
      day(inv.dueDate),
      day(inv.paidAt),
      inv.paymentRef ?? "",
      inv.autoCreated ? "Yes" : "No",
    ];
  });

  return new NextResponse(toCsv([header, ...rows]), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="invoices-${format(new Date(), "yyyy-MM-dd")}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
