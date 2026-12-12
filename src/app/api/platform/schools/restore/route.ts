import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { authorizeRoute } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { recordPlanEvents } from "@/lib/plan-events";
import { RestoreError, restoreSchool } from "@/lib/school-archive";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Rebuilds a permanently deleted school from its export ZIP (multipart field "file"). */
export async function POST(request: Request) {
  const auth = await authorizeRoute("platform.editSchools");
  if (!auth.ok) return auth.response;

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose the export ZIP to restore." }, { status: 400 });

  try {
    const summary = await restoreSchool(new Uint8Array(await file.arrayBuffer()));
    const school = await prisma.school.findUniqueOrThrow({ where: { id: summary.schoolId } });
    await recordAudit(auth.session, {
      action: "CREATE",
      entityType: "School",
      entityId: school.id,
      entityLabel: school.name,
      after: school,
      description: `Restored from export: ${summary.rows} rows in ${summary.tables} tables`,
      schoolId: school.id,
    });
    await recordPlanEvents(prisma, school, [{ kind: "CREATED", toPlan: school.plan, isTrial: school.planIsTrial, planExpiresAt: school.planExpiresAt, note: "Restored from export" }], auth.session.name || auth.session.email);
    revalidatePath("/platform/schools");
    return NextResponse.json(summary);
  } catch (err) {
    if (err instanceof RestoreError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("[restore school] failed", err);
    return NextResponse.json({ error: "The restore failed and nothing was changed. The file may be from an older version or damaged." }, { status: 500 });
  }
}
