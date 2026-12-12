import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { authorizeRoute } from "@/lib/auth/guard";
import { getPlatformSettings } from "@/lib/platform-settings";
import { buildInvoicePdf, invoiceFileName } from "@/lib/invoice-pdf";
import { invoicesPayableOnline } from "@/lib/payments/platform-gateway";

export const dynamic = "force-dynamic";

/** A school's own invoice as a PDF, for the leaders who see the Plan page's billing. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorizeRoute("support.tickets", { requireSchool: true });
  if (!auth.ok) return auth.response;
  const { id } = await params;

  const [invoice, settings, payOnline] = await Promise.all([
    prisma.invoice.findFirst({ where: { id, schoolId: auth.session.schoolId, status: { not: "VOID" } }, include: { school: true } }),
    getPlatformSettings(),
    invoicesPayableOnline(),
  ]);
  if (!invoice) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });

  return new NextResponse(new Uint8Array(buildInvoicePdf(invoice, invoice.school, settings, { payOnline })), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${invoiceFileName(invoice)}"`,
      "Cache-Control": "no-store",
    },
  });
}
