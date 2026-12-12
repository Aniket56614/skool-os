import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { coverDay } from "@/lib/substitutions";
import { addDays, dayKey, displayTime, longDay, parseDay, schoolToday } from "@/lib/school-day";
import { autoAssignSubstitutes, removeSubstitution } from "@/actions/substitutions";
import { PageHeader } from "@/components/shared/page-header";
import { Panel } from "@/components/shared/panel";
import { EmptyState } from "@/components/shared/empty-state";
import { ProfileBackLink } from "@/components/shared/profile";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { PrintButton } from "@/components/exams/print-button";
import { RunActionButton } from "@/components/library/run-action-button";
import { ConfirmActionButton } from "@/components/transport/confirm-action-button";
import { SubstitutePicker } from "@/components/timetable/substitute-picker";
import { ChevronLeft, ChevronRight, Repeat, UserX } from "lucide-react";

export default async function SubstitutionsPage({ searchParams }: PageProps<"/timetable/substitutions">) {
  const session = await requirePermission("timetable.manage");
  if (!session.schoolId) return null;
  const sp = await searchParams;
  const today = schoolToday();
  const date = parseDay(typeof sp.date === "string" ? sp.date : null) ?? today;
  const key = dayKey(date);
  const isPast = date < today;
  const day = await coverDay(session.schoolId, date);
  const covered = day.slots.filter((s) => s.substitution).length;
  const open = day.slots.length - covered;

  return (
    <div>
      <ProfileBackLink href="/timetable" label="Timetable" />
      <PageHeader
        icon={Repeat}
        title="Substitutions"
        description={`Cover for teachers who are away on ${longDay(date)}. Free teachers are ranked: same subject first, then lightest day, then fewest covers this month.`}
        actions={
          <>
            <PrintButton />
            {!isPast && open > 0 ? <RunActionButton label={`Auto-assign ${open}`} pendingLabel="Assigning…" action={autoAssignSubstitutes.bind(null, key)} /> : null}
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-1.5 print:hidden">
        <Button asChild variant="outline" size="icon-sm" aria-label="Previous day">
          <Link href={`/timetable/substitutions?date=${dayKey(addDays(date, -1))}`}>
            <ChevronLeft className="h-4 w-4" />
          </Link>
        </Button>
        <span className="min-w-40 text-center text-sm font-medium">
          {key === dayKey(today) ? "Today · " : key === dayKey(addDays(today, 1)) ? "Tomorrow · " : ""}
          {date.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}
        </span>
        <Button asChild variant="outline" size="icon-sm" aria-label="Next day">
          <Link href={`/timetable/substitutions?date=${dayKey(addDays(date, 1))}`}>
            <ChevronRight className="h-4 w-4" />
          </Link>
        </Button>
        {key !== dayKey(today) ? (
          <Button asChild variant="ghost" size="sm">
            <Link href="/timetable/substitutions">Today</Link>
          </Button>
        ) : null}
      </div>

      {!day.yearId ? (
        <EmptyState icon={Repeat} title="No active academic year" description="Set the current year in School Setup so the timetable can be read." />
      ) : day.absent.length === 0 ? (
        <EmptyState icon={UserX} title="No teachers away" description="Teachers with approved leave, or marked absent in staff attendance, show up here with their periods." />
      ) : (
        <div className="space-y-5">
          <Panel icon={UserX} title="Away" description={`${day.absent.length} teacher${day.absent.length === 1 ? "" : "s"} · ${covered}/${day.slots.length} periods covered`}>
            <ul className="flex flex-wrap gap-2 pb-4">
              {day.absent.map((a) => (
                <li key={a.staffId} className="rounded-full border px-3 py-1 text-sm">
                  {a.name} <span className="text-muted-foreground">· {a.reason} · {a.periods} period{a.periods === 1 ? "" : "s"}</span>
                </li>
              ))}
            </ul>
          </Panel>

          {day.slots.length === 0 ? (
            <EmptyState icon={Repeat} title="Nothing to cover" description="The teachers away have no periods on the timetable this day." />
          ) : (
            <Panel flush icon={Repeat} title="Periods to cover" description={open ? `${open} still need someone` : "All covered"}>
              <ul className="divide-y">
                {day.slots.map((s) => (
                  <li key={s.slotId} className="flex flex-col gap-3 px-4 py-3.5 sm:px-5 lg:flex-row lg:items-center lg:justify-between print:break-inside-avoid">
                    <div className="flex min-w-0 gap-3">
                      <div className="w-20 shrink-0">
                        <p className="text-sm font-semibold text-foreground">{s.periodName}</p>
                        <p className="text-xs text-muted-foreground tabular-nums">{displayTime(s.startTime)}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="font-medium text-foreground">
                          {s.classLabel} · {s.subjectName}
                        </p>
                        <p className="text-xs text-subtle-foreground">
                          {s.absentName} · {s.absentReason}
                        </p>
                      </div>
                    </div>
                    {s.substitution ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge status="DONE" label={`Covered by ${s.substitution.name}`} />
                        {!isPast ? (
                          <span className="flex items-center gap-1 print:hidden">
                            <SubstitutePicker dateKey={key} slotId={s.slotId} candidates={[{ staffId: s.substitution.staffId, name: s.substitution.name, reason: "assigned" }, ...s.candidates]} currentId={s.substitution.staffId} />
                            <ConfirmActionButton label="Remove cover" confirmMessage={`Remove ${s.substitution.name} from this period?`} action={removeSubstitution.bind(null, s.substitution.id)} />
                          </span>
                        ) : null}
                      </div>
                    ) : isPast ? (
                      <StatusBadge status="OVERDUE" label="Not covered" />
                    ) : (
                      <div className="print:hidden">
                        <SubstitutePicker dateKey={key} slotId={s.slotId} candidates={s.candidates} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      )}
    </div>
  );
}
