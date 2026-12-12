/* eslint-disable @next/next/no-img-element -- school logos and student photos come from the upload CDN */
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { canMarkPaper, markingScope } from "@/lib/exam-access";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink } from "@/components/shared/profile";
import { EmptyState } from "@/components/shared/empty-state";
import { PrintButton } from "@/components/exams/print-button";
import { cn } from "@/lib/utils";
import { Armchair, ClipboardList, IdCard } from "lucide-react";

function day(d: Date | null) {
  return d ? d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "Date TBA";
}

/** Printable admit cards (two per A4 page) or per-paper seating plans for one class. */
export default async function ExamPrintPage({ params, searchParams }: PageProps<"/exams/[id]/print">) {
  const session = await requirePermission("exams.enterMarks");
  if (!session.schoolId) return null;
  const { id } = await params;
  const sp = await searchParams;
  const schoolId = session.schoolId;
  const classId = typeof sp.class === "string" ? sp.class : null;
  const kind = sp.kind === "seating" ? "seating" : "admit";
  if (!classId) notFound();

  const [school, exam, cls] = await Promise.all([
    prisma.school.findUnique({ where: { id: schoolId } }),
    prisma.exam.findFirst({
      where: { id, schoolId },
      include: {
        academicYear: true,
        subjects: {
          where: { classId },
          include: { subject: true, room: true, invigilator: true },
          orderBy: [{ examDate: { sort: "asc", nulls: "last" } }, { startTime: "asc" }, { subject: { name: "asc" } }],
        },
      },
    }),
    prisma.schoolClass.findFirst({ where: { id: classId, schoolId } }),
  ]);
  if (!school || !exam || !cls) notFound();

  const scope = await markingScope(session, schoolId);
  if (!scope?.all && !exam.subjects.some((s) => canMarkPaper(scope, classId, s.subjectId))) notFound();

  const students = await prisma.student.findMany({
    where: { schoolId, classId, status: "ACTIVE" },
    include: { section: true },
    orderBy: [{ section: { name: "asc" } }, { rollNumber: "asc" }, { firstName: "asc" }],
  });

  const title = kind === "admit" ? `Admit cards — ${cls.name}` : `Seating plans — ${cls.name}`;
  const header = (
    <div className="flex items-center gap-3">
      {school.logoUrl ? <img src={school.logoUrl} alt="" className="size-10 shrink-0 rounded-md object-contain" /> : null}
      <div className="min-w-0">
        <p className="font-semibold">{school.name}</p>
        <p className="text-xs text-muted-foreground">
          {exam.name} · {exam.academicYear.name}
        </p>
      </div>
    </div>
  );

  return (
    <div>
      <ProfileBackLink href={`/exams/${exam.id}?class=${classId}`} label={`${exam.name} · ${cls.name}`} />
      <PageHeader
        icon={kind === "admit" ? IdCard : Armchair}
        title={title}
        description={kind === "admit" ? `${students.length} cards · two per A4 page` : `${exam.subjects.length} paper${exam.subjects.length === 1 ? "" : "s"} · one per page`}
        actions={students.length && exam.subjects.length ? <PrintButton /> : undefined}
      />

      {students.length === 0 || exam.subjects.length === 0 ? (
        <EmptyState icon={ClipboardList} title="Nothing to print" description={students.length === 0 ? "No active students in this class." : "No papers on this class's date sheet."} />
      ) : kind === "admit" ? (
        <div id="exam-print" className="grid gap-4 print:block">
          {students.map((st) => (
            <article key={st.id} className="surface break-inside-avoid overflow-hidden print:mb-4 print:rounded-md print:shadow-none">
              <header className="flex items-center justify-between gap-3 border-b px-5 py-3">
                {header}
                <p className="text-label shrink-0">Admit card</p>
              </header>
              <div className="flex gap-4 px-5 py-3">
                {st.photoUrl ? (
                  <img src={st.photoUrl} alt="" className="h-20 w-16 shrink-0 rounded-md border object-cover" />
                ) : (
                  <div className="flex h-20 w-16 shrink-0 items-center justify-center rounded-md border border-dashed text-[0.625rem] text-subtle-foreground">Photo</div>
                )}
                <dl className="grid flex-1 grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-4">
                  {[
                    ["Name", `${st.firstName} ${st.lastName}`],
                    ["Class", `${cls.name}-${st.section.name}`],
                    ["Roll no.", st.rollNumber ?? "—"],
                    ["Admission no.", st.admissionNumber],
                  ].map(([k, v]) => (
                    <div key={k} className="min-w-0">
                      <dt className="text-xs text-muted-foreground">{k}</dt>
                      <dd className="truncate font-medium">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <table className="w-full border-t text-xs">
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th className="px-5 py-1.5 font-medium">Date</th>
                    <th className="py-1.5 font-medium">Subject</th>
                    <th className="py-1.5 font-medium">Time</th>
                    <th className="px-5 py-1.5 font-medium">Room</th>
                  </tr>
                </thead>
                <tbody className="divide-y border-t">
                  {exam.subjects.map((p) => (
                    <tr key={p.id}>
                      <td className="px-5 py-1.5 whitespace-nowrap">{day(p.examDate)}</td>
                      <td className="py-1.5 font-medium">{p.subject.name}</td>
                      <td className="py-1.5 whitespace-nowrap tabular-nums">{p.startTime ? `${p.startTime}${p.endTime ? `–${p.endTime}` : ""}` : "—"}</td>
                      <td className="px-5 py-1.5">{p.room?.name ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <footer className="grid grid-cols-2 gap-8 px-5 pt-8 pb-3 text-center text-[0.6875rem] text-muted-foreground">
                <div className="border-t pt-1">Student&apos;s signature</div>
                <div className="border-t pt-1">Principal</div>
              </footer>
            </article>
          ))}
        </div>
      ) : (
        <div id="exam-print" className="space-y-4">
          {exam.subjects.map((p) => {
            const over = p.room?.capacity ? students.length - p.room.capacity : 0;
            return (
              <article key={p.id} className="surface break-after-page overflow-hidden print:shadow-none">
                <header className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
                  {header}
                  <div className="text-right text-sm">
                    <p className="font-semibold">
                      {cls.name} · {p.subject.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {day(p.examDate)}
                      {p.startTime ? ` · ${p.startTime}${p.endTime ? `–${p.endTime}` : ""}` : ""}
                    </p>
                  </div>
                </header>
                <div className="flex flex-wrap gap-x-6 gap-y-1 border-b px-5 py-2.5 text-sm">
                  <span>
                    Room <span className="font-medium">{p.room?.name ?? "not set"}</span>
                    {p.room?.capacity ? <span className="text-muted-foreground"> · {p.room.capacity} seats</span> : null}
                  </span>
                  <span>
                    Invigilator <span className="font-medium">{p.invigilator ? `${p.invigilator.firstName} ${p.invigilator.lastName}` : "not assigned"}</span>
                  </span>
                  <span className="text-muted-foreground">{students.length} students</span>
                  {over > 0 ? <span className="font-medium text-rose">{over} more students than seats — use a second room</span> : null}
                </div>
                <ol className="grid grid-cols-2 gap-1.5 p-4 sm:grid-cols-4 lg:grid-cols-6 print:grid-cols-6">
                  {students.map((st, i) => (
                    <li
                      key={st.id}
                      className={cn("rounded-md border px-2 py-1.5 text-xs", p.room?.capacity && i >= p.room.capacity && "border-rose/50 bg-rose/6")}
                    >
                      <span className="block text-[0.625rem] text-subtle-foreground tabular-nums">Seat {i + 1}</span>
                      <span className="block truncate font-medium">
                        {st.firstName} {st.lastName}
                      </span>
                      <span className="block text-[0.625rem] text-muted-foreground">
                        {st.section.name}
                        {st.rollNumber ? ` · ${st.rollNumber}` : ""}
                      </span>
                    </li>
                  ))}
                </ol>
              </article>
            );
          })}
        </div>
      )}

      <style>{`
        @media print {
          @page { size: A4; margin: 10mm; }
          body * { visibility: hidden; }
          #exam-print, #exam-print * { visibility: visible; }
          #exam-print { position: absolute; left: 0; top: 0; width: 100%; }
        }
      `}</style>
    </div>
  );
}
