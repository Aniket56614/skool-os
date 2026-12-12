import { NextResponse, type NextRequest } from "next/server";
import { authorizeRoute } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { buildWorkbook, XLSX_MIME } from "@/lib/xlsx";
import { loadTimetableRefs } from "@/lib/timetable/refs";
import { buildTimetableSheets } from "@/lib/timetable/sheet";

export const dynamic = "force-dynamic";

/**
 * The whole school's timetable, one sheet per section, in the layout the importer reads.
 * `?blank=1` gives the empty template (same sheets, no periods filled in).
 */
export async function GET(request: NextRequest) {
  const auth = await authorizeRoute("timetable.manage", { requireSchool: true });
  if (!auth.ok) return auth.response;
  const schoolId = auth.session.schoolId;

  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { currentAcademicYearId: true } });
  if (!school?.currentAcademicYearId) return NextResponse.json({ error: "Set a current academic year first." }, { status: 400 });

  const blank = new URL(request.url).searchParams.get("blank") === "1";
  const refs = await loadTimetableRefs(schoolId, school.currentAcademicYearId);
  const slots = blank
    ? []
    : await prisma.timetableSlot.findMany({
        where: { schoolId, academicYearId: school.currentAcademicYearId },
        select: { sectionId: true, dayOfWeek: true, periodId: true, subjectId: true, staffId: true, roomId: true },
      });

  const sheets = buildTimetableSheets(
    refs,
    slots.map((s) => ({ ...s, day: s.dayOfWeek }))
  );
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(buildWorkbook(sheets), {
    headers: {
      "Content-Type": XLSX_MIME,
      "Content-Disposition": `attachment; filename="${blank ? "timetable-import-template" : `timetable-${stamp}`}.xlsx"`,
    },
  });
}
