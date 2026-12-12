import { NextResponse, type NextRequest } from "next/server";
import { authorizeRoute } from "@/lib/auth/guard";
import { runReport } from "@/lib/reports/run";
import { buildXlsx, XLSX_MIME } from "@/lib/xlsx";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  // Each report additionally checks its own data permission inside runReport.
  const auth = await authorizeRoute("reports.view");
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const { key } = await params;
  const raw: Record<string, string> = {};
  for (const [k, v] of new URL(request.url).searchParams) raw[k] = v;

  const run = await runReport(key, session, raw);
  if (!run.ok) return NextResponse.json({ error: run.error }, { status: run.status });

  const stamp = new Date().toISOString().slice(0, 10);
  const { columns, rows, totals } = run.result;
  const xlsx = buildXlsx({
    name: run.report.title,
    header: columns.map((c) => c.label),
    rows: [...rows, ...(totals ? [totals] : [])].map((row) => columns.map((c) => row[c.key] ?? null)),
  });
  return new NextResponse(xlsx, {
    headers: {
      "Content-Type": XLSX_MIME,
      "Content-Disposition": `attachment; filename="${run.report.key}-${stamp}.xlsx"`,
    },
  });
}
