import { NextResponse } from "next/server";
import { format } from "date-fns";
import { prisma } from "@/lib/db";
import { authorizeRoute } from "@/lib/auth/guard";
import { slugify } from "@/lib/slug";
import { exportSchool } from "@/lib/school-archive";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Everything a school owns, as a ZIP with one CSV per table (see
 * school-archive.ts). For schools that leave or ask for their data, and before
 * a scheduled deletion; the same ZIP can rebuild the school if it's deleted.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorizeRoute("platform.editSchools");
  if (!auth.ok) return auth.response;
  const { id } = await params;

  const school = await prisma.school.findUnique({ where: { id }, select: { name: true } });
  if (!school) return NextResponse.json({ error: "School not found" }, { status: 404 });

  const zip = await exportSchool(id);
  const name = `${slugify(school.name) || "school"}-export-${format(new Date(), "yyyy-MM-dd")}.zip`;
  return new NextResponse(Buffer.from(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
