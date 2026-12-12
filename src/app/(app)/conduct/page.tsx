import Link from "next/link";
import { redirect } from "next/navigation";
import type { ConductKind, ConductStatus, Prisma } from "@prisma/client";
import { requireUser } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { conductScope } from "@/lib/conduct-access";
import { ALL_CATEGORY_LABELS, SEVERITY_LABELS } from "@/lib/conduct";
import { dayKey, longDay, schoolToday } from "@/lib/school-day";
import { createConductRecord, deleteConductRecord, reopenConductRecord, resolveConductRecord, updateConductRecord } from "@/actions/conduct";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { ProfileBackLink } from "@/components/shared/profile";
import { Badge } from "@/components/ui/badge";
import { FormDialog } from "@/components/transport/form-dialog";
import { ConfirmActionButton } from "@/components/transport/confirm-action-button";
import { RunActionButton } from "@/components/library/run-action-button";
import { LibrarySearch } from "@/components/library/library-search";
import { conductFields } from "@/components/conduct/fields";
import { Award, Lock, ShieldAlert } from "lucide-react";

export default async function ConductPage({ searchParams }: PageProps<"/conduct">) {
  const session = await requireUser();
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;
  const scope = await conductScope(session);
  if (!scope) redirect("/dashboard?error=forbidden");
  const sp = await searchParams;
  const canRecord = roleCan(session, "conduct.record");
  const canManage = roleCan(session, "conduct.manage");
  const isFamily = !canRecord;

  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const kind = sp.kind === "CONCERN" || sp.kind === "MERIT" ? (sp.kind as ConductKind) : null;
  const status = sp.status === "OPEN" || sp.status === "RESOLVED" ? (sp.status as ConductStatus) : null;
  const studentId = typeof sp.student === "string" ? sp.student : null;
  const adm = typeof sp.adm === "string" ? sp.adm.trim() : "";

  const where: Prisma.ConductRecordWhereInput = {
    AND: [
      scope.where,
      kind ? { kind } : {},
      status ? { status } : {},
      studentId ? { studentId } : {},
      q
        ? {
            OR: [
              { title: { contains: q, mode: "insensitive" } },
              { student: { OR: [{ firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }, { admissionNumber: { contains: q, mode: "insensitive" } }] } },
            ],
          }
        : {},
    ],
  };

  const [records, focusStudent, myStudents, openCount, followUpsDue] = await Promise.all([
    prisma.conductRecord.findMany({
      where,
      include: { student: { include: { class: true, section: true } } },
      orderBy: [{ occurredOn: "desc" }, { createdAt: "desc" }],
      take: 150,
    }),
    studentId ? prisma.student.findFirst({ where: { id: studentId, schoolId }, include: { class: true, section: true } }) : Promise.resolve(null),
    canRecord && !canManage && scope.sectionIds
      ? prisma.student.findMany({
          where: { schoolId, status: "ACTIVE", sectionId: { in: scope.sectionIds } },
          include: { class: true, section: true },
          orderBy: [{ class: { order: "asc" } }, { section: { name: "asc" } }, { firstName: "asc" }],
        })
      : Promise.resolve(null),
    canRecord ? prisma.conductRecord.count({ where: { AND: [scope.where, { status: "OPEN", kind: "CONCERN" }] } }) : Promise.resolve(0),
    canRecord ? prisma.conductRecord.count({ where: { AND: [scope.where, { status: "OPEN", followUpOn: { lte: schoolToday() } }] } }) : Promise.resolve(0),
  ]);

  const studentOptions = myStudents?.map((s) => ({ value: s.id, label: `${s.firstName} ${s.lastName} (${s.class.name}-${s.section.name})` }));
  const today = dayKey(schoolToday());
  const base = { occurredOn: today, shareWithParent: "false", confidential: "false", ...(focusStudent ? { studentId: focusStudent.id, admissionNumber: focusStudent.admissionNumber } : adm ? { admissionNumber: adm } : {}) };
  // FormDialog only submits what it holds, so a teacher's student picker needs a real default, not just the first option shown.
  if (!("studentId" in base) && studentOptions?.length) Object.assign(base, { studentId: studentOptions[0].value });
  const formOpts = { students: studentOptions, canManage };
  const points = focusStudent ? records.reduce((n, r) => n + r.points, 0) : null;

  return (
    <div>
      {focusStudent ? <ProfileBackLink href={`/students/${focusStudent.id}`} label={`${focusStudent.firstName}'s profile`} /> : null}
      <PageHeader
        icon={ShieldAlert}
        title={focusStudent ? `Conduct · ${focusStudent.firstName} ${focusStudent.lastName}` : isFamily ? "Notes from school" : "Conduct & wellbeing"}
        description={
          focusStudent
            ? `${focusStudent.class.name}-${focusStudent.section.name} · ${records.length} entr${records.length === 1 ? "y" : "ies"} · ${points! >= 0 ? "+" : ""}${points} points`
            : isFamily
              ? "Achievements and notes your child's teachers have shared with you."
              : "Concerns, counselling notes and merits, so you know a student's story before you call home."
        }
        actions={
          canRecord ? (
            <>
              <FormDialog title="Record a merit" mode="edit" triggerLabel="Merit" submitLabel="Record merit" fields={conductFields("MERIT", formOpts)} initial={{ ...base, category: "ACHIEVEMENT" }} action={createConductRecord.bind(null, "MERIT")} />
              <FormDialog title="Log a concern" mode="add" addLabel="Log concern" submitLabel="Log concern" fields={conductFields("CONCERN", formOpts)} initial={{ ...base, category: "DISCIPLINE", severity: "LOW" }} action={createConductRecord.bind(null, "CONCERN")} />
            </>
          ) : null
        }
      />

      {canRecord && !focusStudent && (openCount > 0 || followUpsDue > 0) ? (
        <div className="mb-4 flex flex-wrap gap-2">
          {openCount > 0 ? (
            <Link href="/conduct?status=OPEN&kind=CONCERN" className="tone-amber rounded-full border border-tone/30 bg-tone/10 px-3 py-1 text-sm text-tone">
              {openCount} open concern{openCount === 1 ? "" : "s"}
            </Link>
          ) : null}
          {followUpsDue > 0 ? (
            <Link href="/conduct?status=OPEN" className="tone-rose rounded-full border border-tone/30 bg-tone/10 px-3 py-1 text-sm text-tone">
              {followUpsDue} follow-up{followUpsDue === 1 ? "" : "s"} due
            </Link>
          ) : null}
        </div>
      ) : null}

      {!isFamily ? (
        <LibrarySearch
          placeholder="Search student, admission no. or summary"
          filters={[
            { key: "kind", label: "Type", options: [{ value: "CONCERN", label: "Concerns" }, { value: "MERIT", label: "Merits" }] },
            { key: "status", label: "Status", options: [{ value: "OPEN", label: "Open" }, { value: "RESOLVED", label: "Resolved" }] },
          ]}
        />
      ) : null}

      {records.length === 0 ? (
        <EmptyState
          icon={ShieldAlert}
          title={q || kind || status ? "Nothing matches" : isFamily ? "Nothing shared yet" : "No entries yet"}
          description={isFamily ? "When a teacher shares an achievement or a note, it shows up here." : "Log concerns as they happen and record merits too. A balanced record helps when you talk to parents."}
        />
      ) : (
        <ul className="surface divide-y">
          {records.map((r) => {
            const mine = r.reportedById === session.userId || canManage;
            const name = `${r.student.firstName} ${r.student.lastName}`;
            return (
              <li key={r.id} className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-start sm:gap-4 sm:px-5">
                <div className={`mt-0.5 hidden size-8 shrink-0 items-center justify-center rounded-lg sm:flex ${r.kind === "MERIT" ? "tone-emerald bg-tone/10 text-tone" : "tone-amber bg-tone/10 text-tone"}`}>
                  {r.kind === "MERIT" ? <Award className="h-4 w-4" /> : <ShieldAlert className="h-4 w-4" />}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium text-foreground">{r.title}</span>
                    {r.kind === "CONCERN" ? <StatusBadge status={r.severity === "HIGH" ? "CRITICAL" : r.severity === "MEDIUM" ? "WARNING" : "LOW"} label={SEVERITY_LABELS[r.severity]} /> : <StatusBadge status="MERIT" label="Merit" />}
                    {r.kind === "CONCERN" && !isFamily ? <StatusBadge status={r.status} /> : null}
                    {r.confidential ? (
                      <Badge variant="outline" className="gap-1">
                        <Lock className="h-3 w-3" /> Confidential
                      </Badge>
                    ) : null}
                    {r.shareWithParent && !isFamily ? <Badge variant="outline">Shared with parents</Badge> : null}
                  </div>
                  <p className="text-xs text-subtle-foreground">
                    {!focusStudent ? (
                      <>
                        {isFamily ? (
                          name
                        ) : (
                          <Link href={`/conduct?student=${r.studentId}`} className="text-foreground hover:underline">
                            {name}
                          </Link>
                        )}{" "}
                        · {r.student.class.name}-{r.student.section.name} ·{" "}
                      </>
                    ) : null}
                    {ALL_CATEGORY_LABELS[r.category] ?? r.category} · {longDay(r.occurredOn)}
                    {!isFamily ? ` · by ${r.reportedByName}` : ""}
                    {!isFamily && r.points ? ` · ${r.points > 0 ? "+" : ""}${r.points} pts` : ""}
                  </p>
                  {r.description ? <p className="text-sm whitespace-pre-line text-muted-foreground">{r.description}</p> : null}
                  {r.actionTaken && !isFamily ? <p className="text-sm text-muted-foreground">Action taken: {r.actionTaken}</p> : null}
                  {r.followUpOn && r.status === "OPEN" && !isFamily ? (
                    <p className={`text-xs ${dayKey(r.followUpOn) <= today ? "text-rose" : "text-muted-foreground"}`}>Follow up {dayKey(r.followUpOn) <= today ? "due" : "on"} {longDay(r.followUpOn)}</p>
                  ) : null}
                  {r.resolutionNote && !isFamily ? <p className="text-xs text-subtle-foreground">Resolved: {r.resolutionNote}</p> : null}
                </div>
                {mine && canRecord ? (
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {r.kind === "CONCERN" ? (
                      r.status === "OPEN" ? (
                        <FormDialog title={`Resolve: ${r.title}`} mode="edit" triggerLabel="Resolve" submitLabel="Mark resolved" fields={[{ name: "resolutionNote", label: "How was it resolved?", type: "textarea", required: true }]} action={resolveConductRecord.bind(null, r.id)} />
                      ) : (
                        <RunActionButton label="Reopen" action={reopenConductRecord.bind(null, r.id)} />
                      )
                    ) : null}
                    <FormDialog
                      title={`Edit: ${r.title}`}
                      mode="edit"
                      fields={conductFields(r.kind, { ...formOpts, editing: true })}
                      initial={{
                        category: r.category,
                        occurredOn: dayKey(r.occurredOn),
                        severity: r.severity,
                        title: r.title,
                        description: r.description ?? "",
                        actionTaken: r.actionTaken ?? "",
                        followUpOn: r.followUpOn ? dayKey(r.followUpOn) : "",
                        shareWithParent: String(r.shareWithParent),
                        confidential: String(r.confidential),
                      }}
                      action={updateConductRecord.bind(null, r.id)}
                    />
                    <ConfirmActionButton label="Delete entry" confirmMessage={`Delete "${r.title}"? This can't be undone.`} action={deleteConductRecord.bind(null, r.id)} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {records.length === 150 ? <p className="mt-3 text-xs text-muted-foreground">Showing the latest 150. Search or filter to find older entries.</p> : null}
    </div>
  );
}
