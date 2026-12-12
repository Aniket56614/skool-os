import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { teachingStaffWhere } from "@/lib/teaching-staff";
import { RATING_LABELS } from "@/lib/observations";
import { dayKey, longDay, schoolToday } from "@/lib/school-day";
import { createObservation } from "@/actions/observations";
import { PageHeader } from "@/components/shared/page-header";
import { Panel } from "@/components/shared/panel";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { FormDialog } from "@/components/transport/form-dialog";
import { observationFields } from "@/components/observations/fields";
import { ArrowUpRight, Eye } from "lucide-react";

/** A teacher not visited in this many days shows as due for an observation. */
const DUE_AFTER_DAYS = 60;
const RATING_TONE: Record<number, "emerald" | "blue" | "amber" | "rose"> = { 4: "emerald", 3: "blue", 2: "amber", 1: "rose" };

export default async function ObservationsPage() {
  const session = await requireUser();
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;
  const canManage = roleCan(session, "observations.manage");
  if (!canManage && !roleCan(session, "observations.viewOwn")) redirect("/dashboard?error=forbidden");

  if (!canManage) {
    const mine = await prisma.classObservation.findMany({ where: { schoolId, staffId: session.staffId ?? "", sharedAt: { not: null } }, orderBy: { observedOn: "desc" } });
    return (
      <div>
        <PageHeader icon={Eye} title="My observations" description="Feedback from classroom visits. Read it and add your own reflection." />
        {mine.length === 0 ? (
          <EmptyState icon={Eye} title="No observations yet" description="When someone observes your class and shares their feedback, it appears here." />
        ) : (
          <ul className="surface divide-y">
            {mine.map((o) => (
              <li key={o.id}>
                <Link href={`/observations/${o.id}`} className="flex items-start justify-between gap-3 px-4 py-3.5 hover:bg-accent/40 sm:px-5">
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-medium text-foreground">
                      {longDay(o.observedOn)}
                      {o.classLabel || o.subjectName ? ` · ${[o.classLabel, o.subjectName].filter(Boolean).join(" ")}` : ""}
                    </p>
                    <p className="text-xs text-subtle-foreground">By {o.observerName}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {o.overall ? <StatusBadge status="x" tone={RATING_TONE[o.overall]} label={RATING_LABELS[o.overall]} /> : null}
                    {!o.acknowledgedAt ? <StatusBadge status="PENDING" label="Respond" /> : null}
                    <ArrowUpRight className="h-4 w-4 text-muted-foreground" />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  const [observations, teachers] = await Promise.all([
    prisma.classObservation.findMany({ where: { schoolId }, include: { staff: true }, orderBy: { observedOn: "desc" }, take: 100 }),
    prisma.staff.findMany({ where: { schoolId, employmentStatus: "ACTIVE", ...teachingStaffWhere }, orderBy: { firstName: "asc" }, select: { id: true, firstName: true, lastName: true, designation: true } }),
  ]);
  const last = await prisma.classObservation.groupBy({ by: ["staffId"], where: { schoolId }, _max: { observedOn: true } });
  const lastBy = new Map(last.map((l) => [l.staffId, l._max.observedOn]));
  const cutoff = new Date(schoolToday().getTime() - DUE_AFTER_DAYS * 86_400_000);
  const due = teachers
    .filter((t) => t.id !== session.staffId)
    .map((t) => ({ ...t, last: lastBy.get(t.id) ?? null }))
    .filter((t) => !t.last || t.last < cutoff)
    .sort((a, b) => (a.last?.getTime() ?? 0) - (b.last?.getTime() ?? 0));
  const staffOptions = teachers.filter((t) => t.id !== session.staffId).map((t) => ({ value: t.id, label: `${t.firstName} ${t.lastName} · ${t.designation}` }));

  return (
    <div>
      <PageHeader
        icon={Eye}
        title="Classroom observations"
        description="Visit classes, rate what you saw, and share feedback so teachers can grow."
        actions={
          <FormDialog
            title="Record an observation"
            mode="add"
            addLabel="New observation"
            submitLabel="Save"
            fields={observationFields(staffOptions, true)}
            initial={{ staffId: staffOptions[0]?.value ?? "", observedOn: dayKey(schoolToday()), share: "true" }}
            action={createObservation}
          />
        }
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel flush icon={Eye} title="Recent observations" description={`${observations.length} recorded`}>
          {observations.length === 0 ? (
            <EmptyState bordered={false} icon={Eye} title="No observations yet" description="Start with the teachers listed as due for a visit." />
          ) : (
            <ul className="divide-y">
              {observations.map((o) => (
                <li key={o.id}>
                  <Link href={`/observations/${o.id}`} className="flex items-start justify-between gap-3 px-4 py-3.5 hover:bg-accent/40 sm:px-5">
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-medium text-foreground">
                        {o.staff.firstName} {o.staff.lastName}
                      </p>
                      <p className="text-xs text-subtle-foreground">
                        {longDay(o.observedOn)}
                        {o.classLabel || o.subjectName ? ` · ${[o.classLabel, o.subjectName].filter(Boolean).join(" ")}` : ""} · by {o.observerName}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                      {o.overall ? <StatusBadge status="x" tone={RATING_TONE[o.overall]} label={RATING_LABELS[o.overall]} /> : null}
                      {!o.sharedAt ? <StatusBadge status="DRAFT" label="Not shared" /> : o.acknowledgedAt ? <StatusBadge status="DONE" label="Teacher responded" /> : null}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Due for a visit" description={`Not observed in ${DUE_AFTER_DAYS} days`}>
          {due.length === 0 ? (
            <p className="pb-4 text-sm text-muted-foreground">Every teacher has been observed recently.</p>
          ) : (
            <ul className="space-y-2 pb-4">
              {due.slice(0, 15).map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 text-foreground">
                    {t.firstName} {t.lastName}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">{t.last ? longDay(t.last) : "Never"}</span>
                </li>
              ))}
              {due.length > 15 ? <li className="text-xs text-muted-foreground">and {due.length - 15} more</li> : null}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
