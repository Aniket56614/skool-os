/* eslint-disable @next/next/no-img-element -- school logos and photos come from the upload CDN */
import type { ReportCardData } from "@/lib/report-cards";
import { formatMarks } from "@/lib/exam-results";
import { cn } from "@/lib/utils";
import { FitSwitch } from "@/components/shared/fit-switch";
import { CO_SCHOLASTIC_GRADES } from "@/lib/co-scholastic";

/**
 * One student's printable report card. Sized for A4 portrait; when several are
 * rendered in a row each starts on a new printed page.
 */
export function ReportCard({ data }: { data: ReportCardData }) {
  const split = data.rows.some((r) => r.practicalMax);
  return (
    <article className="report-card surface mx-auto max-w-3xl break-after-page overflow-hidden print:max-w-none print:rounded-none print:border-0 print:shadow-none">
      <header className="flex items-center gap-3 border-b px-4 py-4 sm:gap-4 sm:px-6 sm:py-5">
        {data.school.logoUrl ? (
          <img src={data.school.logoUrl} alt="" className="size-11 shrink-0 rounded-lg object-contain sm:size-14" />
        ) : (
          <span className="flex size-11 shrink-0 items-center sm:size-14 justify-center rounded-lg bg-primary/12 text-lg font-semibold text-primary">
            {data.school.name.slice(0, 1)}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-base leading-snug font-semibold sm:text-lg">{data.school.name}</p>
          {data.school.address ? <p className="text-xs text-muted-foreground">{data.school.address}</p> : null}
        </div>
        <div className="max-w-[40%] shrink-0 text-right">
          <p className="text-label">Report card</p>
          <p className="text-sm font-medium">{data.exam.name}</p>
          <p className="text-xs text-muted-foreground">{data.exam.yearName}</p>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-x-6 gap-y-3 border-b px-4 py-4 text-sm sm:grid-cols-4 sm:px-6">
        <Field label="Student" value={data.student.name} wide />
        <Field label="Class" value={data.student.classLabel} />
        <Field label="Roll no." value={data.student.rollNumber ?? "—"} />
        <Field label="Admission no." value={data.student.admissionNumber} />
        <Field label="Attendance" value={data.attendance ? `${data.attendance.present}/${data.attendance.total} days (${Math.round((data.attendance.present / data.attendance.total) * 100)}%)` : "—"} wide />
        <Field label="Class teacher" value={data.classTeacher ?? "—"} />
      </section>

      <div className="px-4 py-4 sm:px-6">
        {data.rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No papers are scheduled for this class in this exam.</p>
        ) : (
          <FitSwitch
            table={
              <table className="w-full border-collapse text-sm whitespace-nowrap [&_td+td]:pl-4 [&_th+th]:pl-4">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="py-2 font-medium">Subject</th>
                    {split ? (
                      <>
                        <th className="py-2 text-right font-medium">Theory</th>
                        <th className="py-2 text-right font-medium">Practical</th>
                      </>
                    ) : null}
                    <th className="py-2 text-right font-medium">Marks</th>
                    <th className="py-2 text-right font-medium">Max</th>
                    <th className="py-2 text-right font-medium">Grade</th>
                    <th className="py-2 text-right font-medium">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => {
                    const theory = r.marksObtained !== null && r.practicalMarks !== null ? r.marksObtained - r.practicalMarks : null;
                    return (
                      <tr key={r.subjectName} className="border-b">
                        <td className="py-2">{r.subjectName}</td>
                        {split ? (
                          <>
                            <td className="py-2 text-right text-muted-foreground tabular-nums">{r.practicalMax ? formatMarks(theory) : "—"}</td>
                            <td className="py-2 text-right text-muted-foreground tabular-nums">{r.practicalMax ? formatMarks(r.practicalMarks) : "—"}</td>
                          </>
                        ) : null}
                        <td className="py-2 text-right font-medium tabular-nums">
                          {r.isExempt ? "Exempt" : r.isAbsent ? "Absent" : r.entered ? formatMarks(r.marksObtained) : "—"}
                        </td>
                        <td className="py-2 text-right text-muted-foreground tabular-nums">{formatMarks(r.maxMarks)}</td>
                        <td className="py-2 text-right">{r.grade ?? "—"}</td>
                        <td className={cn("py-2 text-right text-xs font-semibold", r.isExempt || !r.entered ? "text-subtle-foreground" : r.passed ? "text-emerald" : "text-rose")}>
                          {r.isExempt ? "—" : r.entered ? (r.passed ? "Pass" : "Fail") : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            }
            cards={
              <ul className="divide-y">
                {data.rows.map((r) => {
                  const theory = r.marksObtained !== null && r.practicalMarks !== null ? r.marksObtained - r.practicalMarks : null;
                  return (
                    <li key={r.subjectName} className="flex items-start justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{r.subjectName}</p>
                        {split && r.practicalMax ? (
                          <p className="text-xs text-muted-foreground tabular-nums">
                            Theory {formatMarks(theory)} · Practical {formatMarks(r.practicalMarks)}
                          </p>
                        ) : null}
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm tabular-nums">
                          <span className="font-medium">
                            {r.isExempt ? "Exempt" : r.isAbsent ? "Absent" : r.entered ? formatMarks(r.marksObtained) : "—"}
                          </span>
                          <span className="text-muted-foreground"> / {formatMarks(r.maxMarks)}</span>
                        </p>
                        <p className="text-xs">
                          <span className="text-muted-foreground">Grade {r.grade ?? "—"}</span>
                          {!r.isExempt && r.entered ? (
                            <span className={cn("ml-1.5 font-semibold", r.passed ? "text-emerald" : "text-rose")}>{r.passed ? "Pass" : "Fail"}</span>
                          ) : null}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            }
          />
        )}
      </div>

      <section className="grid grid-cols-2 gap-px border-y bg-border sm:grid-cols-5 [&>:last-child]:col-span-2 sm:[&>:last-child]:col-span-1">
        <Stat label="Total" value={`${formatMarks(data.totalObtained)} / ${formatMarks(data.totalMax)}`} />
        <Stat label="Percentage" value={`${data.percentage.toFixed(1)}%`} />
        <Stat label="Grade" value={data.grade} />
        <Stat label="Rank" value={data.rank ? `${data.rank} of ${data.classSize}` : "—"} />
        <Stat label="Result" value={data.passed ? "Pass" : "Fail"} tone={data.passed ? "text-emerald" : "text-rose"} />
      </section>

      {data.coScholastic.length ? (
        <section className="border-b px-4 py-4 sm:px-6">
          <p className="text-label mb-2">Co-scholastic areas</p>
          <ul className="grid grid-cols-1 gap-x-6 gap-y-1.5 sm:grid-cols-2">
            {data.coScholastic.map((c) => (
              <li key={c.area} className="flex items-baseline justify-between gap-3 border-b border-dashed pb-1 text-sm">
                <span>{c.area}</span>
                <span className="font-semibold tabular-nums">
                  {c.grade}
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">{CO_SCHOLASTIC_GRADES.find((g) => g.grade === c.grade)?.label}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="px-4 py-4 sm:px-6">
        <p className="text-label">Class teacher&apos;s remark</p>
        <p className={cn("mt-1 min-h-10 text-sm whitespace-pre-wrap", !data.remark && "text-subtle-foreground")}>{data.remark ?? "—"}</p>
      </section>

      <footer className="grid grid-cols-3 gap-3 px-4 pt-10 sm:gap-6 sm:px-6 pb-6 text-center text-xs text-muted-foreground">
        {["Class teacher", "Principal", "Parent / guardian"].map((s) => (
          <div key={s} className="border-t pt-1.5">
            {s}
          </div>
        ))}
      </footer>
    </article>
  );
}

function Field({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={cn("min-w-0", wide && "col-span-2")}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-medium break-words">{value}</p>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="bg-card px-4 py-3 text-center">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-metric mt-0.5 text-lg", tone)}>{value}</p>
    </div>
  );
}

/** Print styles shared by the single and class-wide report-card pages. */
export function ReportCardPrintStyles() {
  return (
    <style>{`
      @media print {
        @page { size: A4; margin: 12mm; }
        body * { visibility: hidden; }
        #report-cards-print, #report-cards-print * { visibility: visible; }
        #report-cards-print { position: absolute; left: 0; top: 0; width: 100%; }
        .report-card { break-after: page; }
        .report-card:last-child { break-after: auto; }
      }
    `}</style>
  );
}
