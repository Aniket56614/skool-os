import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { OBSERVATION_CRITERIA, RATING_LABELS, parseRatings } from "@/lib/observations";
import { dayKey, longDay } from "@/lib/school-day";
import { acknowledgeObservation, deleteObservation, shareObservation, updateObservation } from "@/actions/observations";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink } from "@/components/shared/profile";
import { StatusBadge } from "@/components/shared/status-badge";
import { PrintButton } from "@/components/exams/print-button";
import { FormDialog } from "@/components/transport/form-dialog";
import { ConfirmActionButton } from "@/components/transport/confirm-action-button";
import { RunActionButton } from "@/components/library/run-action-button";
import { observationFields } from "@/components/observations/fields";
import { cn } from "@/lib/utils";
import { Eye } from "lucide-react";

export default async function ObservationPage({ params }: PageProps<"/observations/[id]">) {
  const session = await requireUser();
  if (!session.schoolId) return null;
  const { id } = await params;
  const canManage = roleCan(session, "observations.manage");
  if (!canManage && !roleCan(session, "observations.viewOwn")) redirect("/dashboard?error=forbidden");

  const o = await prisma.classObservation.findFirst({ where: { id, schoolId: session.schoolId }, include: { staff: true } });
  if (!o) notFound();
  const isTeacher = o.staffId === session.staffId;
  if (!canManage && !(isTeacher && o.sharedAt)) notFound();
  const ratings = parseRatings(o.ratings);

  return (
    <div>
      <ProfileBackLink href="/observations" label="Observations" />
      <PageHeader
        icon={Eye}
        title={`${o.staff.firstName} ${o.staff.lastName}`}
        description={`${longDay(o.observedOn)}${o.classLabel || o.subjectName ? ` · ${[o.classLabel, o.subjectName].filter(Boolean).join(" ")}` : ""} · observed by ${o.observerName}`}
        actions={
          <>
            <PrintButton />
            {canManage && !o.sharedAt ? <RunActionButton label="Share with teacher" action={shareObservation.bind(null, o.id)} /> : null}
            {canManage && !o.acknowledgedAt ? (
              <FormDialog
                title="Edit observation"
                mode="edit"
                triggerLabel="Edit"
                fields={observationFields(null, false)}
                initial={{
                  observedOn: dayKey(o.observedOn),
                  classLabel: o.classLabel ?? "",
                  subjectName: o.subjectName ?? "",
                  strengths: o.strengths ?? "",
                  improvements: o.improvements ?? "",
                  ...Object.fromEntries(OBSERVATION_CRITERIA.map((c) => [c.key, ratings[c.key] ? String(ratings[c.key]) : ""])),
                }}
                action={updateObservation.bind(null, o.id)}
              />
            ) : null}
            {canManage ? <ConfirmActionButton label="Delete observation" confirmMessage="Delete this observation?" action={deleteObservation.bind(null, o.id)} redirectTo="/observations" /> : null}
          </>
        }
      >
        <div className="flex flex-wrap gap-2">
          {o.overall ? <StatusBadge status="x" tone={o.overall >= 3 ? "emerald" : o.overall === 2 ? "amber" : "rose"} label={`Overall: ${RATING_LABELS[o.overall]}`} /> : null}
          {!o.sharedAt ? <StatusBadge status="DRAFT" label="Not shared yet" /> : null}
        </div>
      </PageHeader>

      <div className="surface mb-5 divide-y">
        {OBSERVATION_CRITERIA.map((c) => {
          const r = ratings[c.key];
          return (
            <div key={c.key} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <span className="text-sm text-foreground">{c.label}</span>
              <div className="flex items-center gap-2">
                <div className="flex gap-1" aria-hidden>
                  {[1, 2, 3, 4].map((n) => (
                    <span key={n} className={cn("h-2 w-7 rounded-full", r && n <= r ? (r >= 3 ? "bg-emerald" : r === 2 ? "bg-amber" : "bg-rose") : "bg-muted")} />
                  ))}
                </div>
                <span className="w-28 text-right text-xs text-muted-foreground">{r ? RATING_LABELS[r] : "Not rated"}</span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <section className="surface p-4 sm:p-5">
          <h2 className="text-label mb-1.5">What went well</h2>
          <p className="text-sm whitespace-pre-line text-foreground">{o.strengths || "—"}</p>
        </section>
        <section className="surface p-4 sm:p-5">
          <h2 className="text-label mb-1.5">Next steps</h2>
          <p className="text-sm whitespace-pre-line text-foreground">{o.improvements || "—"}</p>
        </section>
      </div>

      <section className="surface mt-5 p-4 sm:p-5">
        <h2 className="text-label mb-1.5">Teacher&apos;s reflection</h2>
        {o.acknowledgedAt ? (
          <p className="text-sm whitespace-pre-line text-foreground">{o.teacherComment || "Read and acknowledged."}</p>
        ) : (
          <p className="text-sm text-muted-foreground">{isTeacher ? "Read the feedback above, then add your reflection." : "The teacher hasn't responded yet."}</p>
        )}
        {isTeacher ? (
          <div className="mt-3 print:hidden">
            <FormDialog
              title="Your reflection"
              mode="edit"
              triggerLabel={o.acknowledgedAt ? "Edit reflection" : "Respond"}
              submitLabel="Save"
              fields={[{ name: "teacherComment", label: "Your reflection (optional)", type: "textarea", placeholder: "What you'll try next, or anything you'd like the observer to know" }]}
              initial={{ teacherComment: o.teacherComment ?? "" }}
              action={acknowledgeObservation.bind(null, o.id)}
            />
          </div>
        ) : null}
      </section>
    </div>
  );
}
