import "server-only";
import { prisma } from "@/lib/db";
import { markingScope, canMarkPaper } from "@/lib/exam-access";
import type { SessionPayload } from "@/lib/auth/session";

export async function questionScope(session: SessionPayload, classId: string, subjectId: string) {
  if (!session.schoolId) return false;
  const [schoolClass, subject, scope] = await Promise.all([
    prisma.schoolClass.findFirst({ where: { id: classId, schoolId: session.schoolId }, select: { id: true } }),
    prisma.subject.findFirst({ where: { id: subjectId, schoolId: session.schoolId }, select: { id: true } }),
    markingScope(session, session.schoolId),
  ]);
  return !!schoolClass && !!subject && canMarkPaper(scope, classId, subjectId);
}

export async function questionPairFilter(session: SessionPayload) {
  const scope = await markingScope(session, session.schoolId!);
  if (scope?.all) return {};
  if (!scope) return { id: { in: [] as string[] } };
  return { OR: [
    { classId: { in: [...scope.classTeacherOf] } },
    ...[...scope.pairs].map(pair => { const [classId, subjectId] = pair.split(":"); return { classId, subjectId }; }),
  ] };
}
