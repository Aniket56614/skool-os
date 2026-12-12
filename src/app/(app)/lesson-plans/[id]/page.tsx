import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { longDay, addDays } from "@/lib/school-day";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink } from "@/components/shared/profile";
import { StatusBadge } from "@/components/shared/status-badge";
import { PrintButton } from "@/components/exams/print-button";
import { DecisionControls } from "@/components/approvals/decision-controls";
import { NotebookPen } from "lucide-react";

const SECTIONS = [
  ["topics", "Topics"],
  ["objectives", "Learning objectives"],
  ["activities", "Teaching activities"],
  ["resources", "Resources"],
  ["assessment", "Homework & checking understanding"],
] as const;

export default async function LessonPlanPage({ params }: PageProps<"/lesson-plans/[id]">) {
  const session = await requireUser();
  if (!session.schoolId) return null;
  const { id } = await params;
  const canReview = roleCan(session, "lessonPlans.review");
  if (!canReview && !roleCan(session, "lessonPlans.write")) redirect("/dashboard?error=forbidden");

  const plan = await prisma.lessonPlan.findFirst({ where: { id, schoolId: session.schoolId }, include: { staff: true, section: { include: { class: true } }, subject: true } });
  if (!plan || (!canReview && plan.staffId !== session.staffId)) notFound();

  return (
    <div>
      <ProfileBackLink href="/lesson-plans" label="Lesson plans" />
      <PageHeader
        icon={NotebookPen}
        title={`${plan.subject.name} · ${plan.section.class.name}-${plan.section.name}`}
        description={`${plan.staff.firstName} ${plan.staff.lastName} · ${longDay(plan.weekStart)} – ${longDay(addDays(plan.weekStart, 5))}`}
        actions={<PrintButton />}
      >
        <StatusBadge status={plan.status} />
      </PageHeader>

      {plan.reviewComment || plan.reviewedAt ? (
        <p className="surface mb-5 px-4 py-3 text-sm sm:px-5">
          <span className="text-muted-foreground">
            {plan.status === "APPROVED" ? "Approved" : "Reviewed"} by {plan.reviewedByName}
            {plan.reviewedAt ? ` on ${plan.reviewedAt.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : ""}
          </span>
          {plan.reviewComment ? <span className="mt-1 block text-foreground">“{plan.reviewComment}”</span> : null}
        </p>
      ) : null}

      <div className="surface divide-y">
        {SECTIONS.map(([key, label]) =>
          plan[key] ? (
            <section key={key} className="px-4 py-4 sm:px-5 print:break-inside-avoid">
              <h2 className="text-label mb-1.5">{label}</h2>
              <p className="text-sm whitespace-pre-line text-foreground">{plan[key]}</p>
            </section>
          ) : null
        )}
      </div>

      {canReview && plan.status === "SUBMITTED" && plan.staffId !== session.staffId ? (
        <div className="surface mt-5 p-4 sm:p-5 print:hidden">
          <h2 className="text-heading mb-3">Your review</h2>
          <DecisionControls kind="lessonPlan" id={plan.id} rejectLabel="Ask for changes" rejectNeedsNote className="flex max-w-lg flex-col gap-2" />
        </div>
      ) : null}
    </div>
  );
}
