"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { recordAudit } from "@/lib/audit";
import { notifyUsers } from "@/lib/notifications";
import { teachingAssignments } from "@/lib/teaching-assignments.server";
import { canTeach } from "@/lib/teaching-assignments";
import { longDay, parseDay, weekStartOf } from "@/lib/school-day";
import { lessonPlanSchema, reviewLessonPlanSchema } from "@/lib/validations/teaching";
import type { ActionResult } from "./auth";

type FormValues = Record<string, string>;
const blank = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

function revalidatePlans(id?: string) {
  revalidatePath("/lesson-plans");
  revalidatePath("/approvals");
  if (id) revalidatePath(`/lesson-plans/${id}`);
}

const planLabel = (p: { section: { name: string; class: { name: string } }; subject: { name: string }; weekStart: Date }) =>
  `${p.section.class.name}-${p.section.name} ${p.subject.name} · week of ${longDay(p.weekStart)}`;

/** Reviewers who hear about a submitted plan: coordinators, else leadership. */
async function reviewerIds(schoolId: string) {
  const coordinators = await prisma.user.findMany({ where: { schoolId, isActive: true, role: "ACADEMIC_COORDINATOR" }, select: { id: true } });
  if (coordinators.length) return coordinators.map((u) => u.id);
  const leaders = await prisma.user.findMany({ where: { schoolId, isActive: true, role: { in: ["PRINCIPAL", "VICE_PRINCIPAL"] } }, select: { id: true } });
  return leaders.map((u) => u.id);
}

/** Creates or updates the teacher's plan for one class, subject and week; optionally submits it for review. */
export async function saveLessonPlan(values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("lessonPlans.write");
  if (!session.schoolId || !session.staffId) return { error: "Your login isn't linked to a staff profile." };
  const schoolId = session.schoolId;
  const parsed = lessonPlanSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const [sectionId, subjectId] = d.pair.split(":");
  const day = parseDay(d.weekStart);
  if (!day) return { error: "Pick a real week." };
  const weekStart = weekStartOf(day);

  const assignments = await teachingAssignments(schoolId, session.staffId);
  if (!canTeach(assignments, sectionId, subjectId)) return { error: "You can only plan for classes and subjects you teach." };

  const submit = d.submit === "true";
  const content = {
    topics: d.topics,
    objectives: blank(d.objectives),
    activities: blank(d.activities),
    resources: blank(d.resources),
    assessment: blank(d.assessment),
  };

  const existing = await prisma.lessonPlan.findUnique({ where: { staffId_sectionId_subjectId_weekStart: { staffId: session.staffId, sectionId, subjectId, weekStart } } });
  if (existing?.status === "APPROVED") return { error: "This plan is already approved. Ask your coordinator if it needs to change." };

  let planId: string;
  try {
    planId = await prisma.$transaction(async (tx) => {
      const statusData = submit ? { status: "SUBMITTED" as const, submittedAt: new Date() } : existing ? {} : { status: "DRAFT" as const };
      if (existing) {
        const updated = await tx.lessonPlan.update({ where: { id: existing.id }, data: { ...content, ...statusData } });
        await recordAudit(session, { action: "UPDATE", entityType: "LessonPlan", entityId: existing.id, before: existing, after: updated, description: submit ? "Submitted for review" : null }, tx);
        return existing.id;
      }
      const created = await tx.lessonPlan.create({ data: { schoolId, staffId: session.staffId!, sectionId, subjectId, weekStart, ...content, ...statusData } });
      await recordAudit(session, { action: "CREATE", entityType: "LessonPlan", entityId: created.id, after: created }, tx);
      return created.id;
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") return { error: "That class or subject no longer exists." };
    throw err;
  }

  if (submit) {
    const plan = await prisma.lessonPlan.findUnique({ where: { id: planId }, include: { section: { include: { class: true } }, subject: true } });
    if (plan) {
      await notifyUsers({
        schoolId,
        category: "GENERAL",
        title: `Lesson plan to review from ${session.name || "a teacher"}`,
        body: planLabel(plan),
        userIds: await reviewerIds(schoolId),
        relatedEntityType: "LessonPlan",
        relatedEntityId: plan.id,
        createdById: session.userId,
      });
    }
  }
  revalidatePlans(planId);
  return { success: submit ? "Plan submitted for review." : "Plan saved as a draft." };
}

export async function submitLessonPlan(planId: string): Promise<ActionResult> {
  const session = await assertPermission("lessonPlans.write");
  const plan = await prisma.lessonPlan.findFirst({ where: { id: planId, schoolId: session.schoolId ?? "", staffId: session.staffId ?? "" }, include: { section: { include: { class: true } }, subject: true } });
  if (!plan) return { error: "Plan not found." };
  if (plan.status === "SUBMITTED" || plan.status === "APPROVED") return { error: "This plan has already been submitted." };
  await prisma.$transaction(async (tx) => {
    const updated = await tx.lessonPlan.update({ where: { id: plan.id }, data: { status: "SUBMITTED", submittedAt: new Date() } });
    await recordAudit(session, { action: "UPDATE", entityType: "LessonPlan", entityId: plan.id, entityLabel: planLabel(plan), before: plan, after: updated, description: "Submitted for review" }, tx);
  });
  await notifyUsers({
    schoolId: plan.schoolId,
    category: "GENERAL",
    title: `Lesson plan to review from ${session.name || "a teacher"}`,
    body: planLabel(plan),
    userIds: await reviewerIds(plan.schoolId),
    relatedEntityType: "LessonPlan",
    relatedEntityId: plan.id,
    createdById: session.userId,
  });
  revalidatePlans(plan.id);
  return { success: "Plan submitted for review." };
}

export async function deleteLessonPlan(planId: string): Promise<ActionResult> {
  const session = await assertPermission("lessonPlans.write");
  const plan = await prisma.lessonPlan.findFirst({ where: { id: planId, schoolId: session.schoolId ?? "", staffId: session.staffId ?? "" } });
  if (!plan) return { error: "Plan not found." };
  if (plan.status === "APPROVED") return { error: "Approved plans are kept on record." };
  await prisma.$transaction(async (tx) => {
    await tx.lessonPlan.delete({ where: { id: plan.id } });
    await recordAudit(session, { action: "DELETE", entityType: "LessonPlan", entityId: plan.id, before: plan }, tx);
  });
  revalidatePlans();
  return { success: "Plan deleted." };
}

export async function reviewLessonPlan(planId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("lessonPlans.review");
  const parsed = reviewLessonPlanSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { decision, comment } = parsed.data;
  if (decision === "CHANGES_REQUESTED" && !comment) return { error: "Say what needs to change so the teacher knows what to fix." };

  const plan = await prisma.lessonPlan.findFirst({
    where: { id: planId, schoolId: session.schoolId ?? "" },
    include: { section: { include: { class: true } }, subject: true, staff: { select: { userId: true } } },
  });
  if (!plan) return { error: "Plan not found." };
  if (plan.status !== "SUBMITTED") return { error: "This plan isn't waiting for review." };
  if (plan.staffId === session.staffId) return { error: "Someone else needs to review your own plan." };

  await prisma.$transaction(async (tx) => {
    const updated = await tx.lessonPlan.update({
      where: { id: plan.id },
      data: { status: decision, reviewedById: session.userId, reviewedByName: session.name || session.email, reviewedAt: new Date(), reviewComment: blank(comment) },
    });
    await recordAudit(session, { action: "UPDATE", entityType: "LessonPlan", entityId: plan.id, entityLabel: planLabel(plan), before: plan, after: updated, description: decision === "APPROVED" ? "Approved" : "Changes requested" }, tx);
  });
  await notifyUsers({
    schoolId: plan.schoolId,
    category: "GENERAL",
    title: decision === "APPROVED" ? "Lesson plan approved" : "Lesson plan needs changes",
    body: `${planLabel(plan)}${comment ? ` · "${comment}"` : ""}`,
    userIds: [plan.staff.userId],
    relatedEntityType: "LessonPlan",
    relatedEntityId: plan.id,
    createdById: session.userId,
  });
  revalidatePlans(plan.id);
  return { success: decision === "APPROVED" ? "Plan approved." : "Sent back to the teacher." };
}
