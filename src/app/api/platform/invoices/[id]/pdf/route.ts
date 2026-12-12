import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { authorizeRoute } from "@/lib/auth/guard";
import { getPlatformSettings } from "@/lib/platform-settings";
import { buildInvoicePdf, invoiceFileName } from "@/lib/invoice-pdf";
import { invoicesPayableOnline } from "@/lib/payments/platform-gateway";

export const dynamic = "force-dynamic";

/** The invoice as a PDF, for Super Admins with billing access. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorizeRoute("platform.billing");
  if (!auth.ok) return auth.response;
  const { id } = await params;

  const [invoice, settings, payOnline] = await Promise.all([prisma.invoice.findUnique({ where: { id }, include: { school: true } }), getPlatformSettings(), invoicesPayableOnline()]);
  if (!invoice) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });

  const pdf = buildInvoicePdf(invoice, invoice.school, settings, { payOnline });
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${invoiceFileName(invoice)}"`,
      "Cache-Control": "no-store",
    },
  });
}
