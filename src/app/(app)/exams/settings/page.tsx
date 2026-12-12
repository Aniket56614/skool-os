import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { gradingPolicy } from "@/lib/exam-access";
import { addCoScholasticArea, addDefaultCoScholasticAreas, deleteCoScholasticArea, updateCoScholasticArea } from "@/actions/co-scholastic";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink } from "@/components/shared/profile";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import { GradingSettings } from "@/components/exams/grading-settings";
import { FormDialog } from "@/components/transport/form-dialog";
import { ConfirmActionButton } from "@/components/transport/confirm-action-button";
import { RunActionButton } from "@/components/library/run-action-button";
import { Award, Palette } from "lucide-react";

export default async function ExamSettingsPage() {
  const session = await requirePermission("exams.manage");
  if (!session.schoolId) return null;
  const [policy, areas] = await Promise.all([
    gradingPolicy(session.schoolId),
    prisma.coScholasticArea.findMany({ where: { schoolId: session.schoolId }, orderBy: [{ order: "asc" }, { name: "asc" }], include: { _count: { select: { grades: true } } } }),
  ]);

  return (
    <div>
      <ProfileBackLink href="/exams" label="All exams" />
      <PageHeader icon={Award} title="Grading scale" description="Your school's grades and pass rule — used for every result, report card and final result." />
      <GradingSettings bands={policy.bands} passRule={policy.passRule} passPercent={policy.passPercent} />

      <Panel
        flush
        icon={Palette}
        title="Co-scholastic areas"
        description="Graded A–E by class teachers on each exam's Co-scholastic tab, and printed on report cards."
        className="mt-6"
        action={
          <div className="flex flex-wrap gap-1.5">
            <RunActionButton label="Add CBSE areas" action={addDefaultCoScholasticAreas} />
            <FormDialog title="Add a co-scholastic area" mode="add" addLabel="Add area" fields={[{ name: "name", label: "Area", type: "text", required: true, placeholder: "e.g. Music, Yoga, Computer Skills" }]} action={addCoScholasticArea} />
          </div>
        }
      >
        {areas.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground sm:px-5">None yet. “Add CBSE areas” sets up Work Education, Art Education, Health & Physical Education and Discipline.</p>
        ) : (
          <ul className="divide-y">
            {areas.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                <div className="min-w-0">
                  <p className="font-medium text-foreground">
                    {a.name}
                    {!a.isActive ? <StatusBadge status="INACTIVE" label="Off" className="ml-2" /> : null}
                  </p>
                  <p className="text-xs text-subtle-foreground">{a._count.grades} grade{a._count.grades === 1 ? "" : "s"} given</p>
                </div>
                <div className="flex shrink-0 gap-0.5">
                  <FormDialog
                    title={`Edit ${a.name}`}
                    mode="edit"
                    fields={[
                      { name: "name", label: "Area", type: "text", required: true },
                      { name: "isActive", label: "Graded on new report cards?", type: "select", required: true, options: [{ value: "true", label: "Yes" }, { value: "false", label: "No, switch it off" }] },
                    ]}
                    initial={{ name: a.name, isActive: String(a.isActive) }}
                    action={updateCoScholasticArea.bind(null, a.id)}
                  />
                  {a._count.grades === 0 ? <ConfirmActionButton label={`Remove ${a.name}`} confirmMessage={`Remove ${a.name}?`} action={deleteCoScholasticArea.bind(null, a.id)} /> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
