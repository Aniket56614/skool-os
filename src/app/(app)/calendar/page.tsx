import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { AUDIENCE_LABELS, KIND_LABELS, loadCalendar, type CalendarItem, type CalendarKind } from "@/lib/calendar";
import { dayKey, displayTime, schoolToday } from "@/lib/school-day";
import { toneClass, type Tone } from "@/lib/tones";
import { cn } from "@/lib/utils";
import { createSchoolEvent, deleteSchoolEvent, updateSchoolEvent } from "@/actions/calendar";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/transport/form-dialog";
import { ConfirmActionButton } from "@/components/transport/confirm-action-button";
import { PrintButton } from "@/components/exams/print-button";
import { eventFields } from "@/components/calendar/fields";
import { CalendarDays, ChevronLeft, ChevronRight, MapPin } from "lucide-react";

const KIND_TONES: Record<CalendarKind, Tone> = { event: "blue", holiday: "rose", exam: "violet", ptm: "cyan", fee: "amber" };
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function monthStart(param: unknown, today: Date) {
  const m = typeof param === "string" ? /^(\d{4})-(\d{2})$/.exec(param) : null;
  const y = m ? Number(m[1]) : today.getUTCFullYear();
  const mo = m ? Number(m[2]) - 1 : today.getUTCMonth();
  return new Date(Date.UTC(y, mo, 1));
}
const monthParam = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

export default async function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const session = await requirePermission("calendar.view");
  if (!session.schoolId) return null;
  const sp = await searchParams;
  const today = schoolToday();
  const todayKey = dayKey(today);
  const first = monthStart(sp.month, today);
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
  const prev = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() - 1, 1));
  const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
  const canManage = roleCan(session, "calendar.manage");

  // The grid runs Monday → Sunday, so it can start in the previous month and end in the next.
  const gridStart = new Date(first.getTime() - ((first.getUTCDay() + 6) % 7) * 86_400_000);
  const gridEnd = new Date(last.getTime() + ((7 - last.getUTCDay()) % 7) * 86_400_000);

  const [items, classes] = await Promise.all([
    loadCalendar(session, gridStart, gridEnd),
    canManage ? prisma.schoolClass.findMany({ where: { schoolId: session.schoolId }, orderBy: { order: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
  ]);
  const classOptions = classes.map((c) => ({ value: c.id, label: c.name }));
  const className = new Map(classes.map((c) => [c.id, c.name]));

  const days: string[] = [];
  for (let t = gridStart.getTime(); t <= gridEnd.getTime(); t += 86_400_000) days.push(dayKey(new Date(t)));
  const onDay = (key: string) => items.filter((i) => i.start <= key && i.end >= key);

  // Agenda: the month's days that have something on, each item listed once on its first day in the month.
  const monthFirstKey = dayKey(first);
  const monthLastKey = dayKey(last);
  const agenda = new Map<string, CalendarItem[]>();
  for (const item of items) {
    if (item.end < monthFirstKey || item.start > monthLastKey) continue;
    const key = item.start < monthFirstKey ? monthFirstKey : item.start;
    agenda.set(key, [...(agenda.get(key) ?? []), item]);
  }
  const agendaDays = [...agenda.keys()].sort();
  const monthLabel = first.toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

  return (
    <div>
      <PageHeader
        icon={CalendarDays}
        title="Calendar"
        description="Events, holidays, exams, parent–teacher meetings and fee due dates in one place."
        actions={
          <>
            <PrintButton />
            {canManage ? (
              <FormDialog
                title="Add to the calendar"
                mode="add"
                addLabel="Add event"
                submitLabel="Add event"
                fields={eventFields(classOptions, true)}
                initial={{ type: "GENERAL", audience: "EVERYONE", startDate: todayKey, notify: "no" }}
                action={createSchoolEvent}
              />
            ) : null}
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-1.5">
          <Button asChild variant="outline" size="icon-sm" aria-label="Previous month">
            <Link href={`/calendar?month=${monthParam(prev)}`}>
              <ChevronLeft className="h-4 w-4" />
            </Link>
          </Button>
          <h2 className="min-w-36 text-center text-heading">{monthLabel}</h2>
          <Button asChild variant="outline" size="icon-sm" aria-label="Next month">
            <Link href={`/calendar?month=${monthParam(next)}`}>
              <ChevronRight className="h-4 w-4" />
            </Link>
          </Button>
          {monthParam(first) !== monthParam(today) ? (
            <Button asChild variant="ghost" size="sm">
              <Link href="/calendar">Today</Link>
            </Button>
          ) : null}
        </div>
        <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground" aria-label="Legend">
          {(Object.keys(KIND_LABELS) as CalendarKind[]).map((k) => (
            <li key={k} className={cn("flex items-center gap-1.5", toneClass(KIND_TONES[k]))}>
              <span className="size-2 rounded-full bg-tone" aria-hidden /> {KIND_LABELS[k]}
            </li>
          ))}
        </ul>
      </div>
      <h2 className="mb-3 hidden text-heading print:block">{monthLabel}</h2>

      {/* Month grid: wide screens only. Phones get the agenda below, which never scrolls sideways. */}
      <div className="surface mb-6 hidden overflow-hidden md:block print:hidden">
        <div className="grid grid-cols-7 border-b text-xs font-medium text-muted-foreground">
          {WEEK.map((d) => (
            <div key={d} className="px-2 py-2">
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((key) => {
            const inMonth = key >= monthFirstKey && key <= monthLastKey;
            const list = onDay(key);
            return (
              <div key={key} className={cn("min-h-28 border-r border-b p-1.5 [&:nth-child(7n)]:border-r-0", !inMonth && "bg-muted/30")}>
                <div className={cn("mb-1 flex size-6 items-center justify-center rounded-full text-xs tabular-nums", key === todayKey ? "bg-primary font-semibold text-primary-foreground" : inMonth ? "text-foreground" : "text-subtle-foreground")}>
                  {Number(key.slice(8))}
                </div>
                <ul className="space-y-0.5">
                  {list.slice(0, 3).map((item) => (
                    <li key={item.id}>
                      <a
                        href={`#d-${item.start < monthFirstKey ? monthFirstKey : item.start}`}
                        className={cn("block truncate rounded px-1.5 py-0.5 text-[0.6875rem] leading-tight bg-tone/12 text-tone hover:bg-tone/20", toneClass(KIND_TONES[item.kind]))}
                        data-keep-truncate
                        title={item.title}
                      >
                        {item.startTime && item.start === key ? `${displayTime(item.startTime)} ` : ""}
                        {item.title}
                      </a>
                    </li>
                  ))}
                  {list.length > 3 ? <li className="px-1.5 text-[0.6875rem] text-muted-foreground">+{list.length - 3} more</li> : null}
                </ul>
              </div>
            );
          })}
        </div>
      </div>

      <section aria-labelledby="agenda-title">
        <h2 id="agenda-title" className="mb-3 text-sm font-medium text-muted-foreground print:hidden">
          {monthLabel} at a glance
        </h2>
        {agendaDays.length === 0 ? (
          <EmptyState icon={CalendarDays} title="Nothing on this month" description={canManage ? "Add events so staff and families can plan ahead." : "Check back later, or look at another month."} />
        ) : (
          <ol className="surface divide-y">
            {agendaDays.map((key) => {
              const d = new Date(`${key}T00:00:00Z`);
              return (
                <li key={key} id={`d-${key}`} className="flex scroll-mt-24 gap-3 px-4 py-3 sm:gap-4 sm:px-5 print:break-inside-avoid">
                  <div className={cn("flex w-11 shrink-0 flex-col items-center rounded-lg border py-1 text-center", key === todayKey && "border-primary/60 bg-primary/10")}>
                    <span className="text-[0.625rem] uppercase text-muted-foreground">{d.toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" })}</span>
                    <span className="text-lg leading-tight font-semibold tabular-nums">{d.getUTCDate()}</span>
                  </div>
                  <ul className="min-w-0 flex-1 space-y-2.5">
                    {agenda.get(key)!.map((item) => (
                      <li key={item.id} className="flex items-start gap-2">
                        <span className={cn("mt-1.5 size-2 shrink-0 rounded-full bg-tone", toneClass(KIND_TONES[item.kind]))} aria-hidden />
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-foreground">
                            {item.href ? (
                              <Link href={item.href} className="hover:underline">
                                {item.title}
                              </Link>
                            ) : (
                              item.title
                            )}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {[
                              item.label,
                              item.start !== item.end ? `until ${new Date(`${item.end}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })}` : null,
                              item.startTime ? `${displayTime(item.startTime)}${item.endTime ? ` – ${displayTime(item.endTime)}` : ""}` : null,
                              item.event && canManage ? AUDIENCE_LABELS[item.event.audience] : null,
                              item.event?.classIds.length ? item.event.classIds.map((id) => className.get(id) ?? "").filter(Boolean).join(", ") : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                          {item.location ? (
                            <p className="flex items-center gap-1 text-xs text-muted-foreground">
                              <MapPin className="h-3 w-3" /> {item.location}
                            </p>
                          ) : null}
                          {item.description ? <p className="mt-0.5 text-sm text-pretty whitespace-pre-line text-muted-foreground">{item.description}</p> : null}
                        </div>
                        {item.event && canManage ? (
                          <div className="flex shrink-0 gap-0.5 print:hidden">
                            <FormDialog
                              title={`Edit ${item.title}`}
                              mode="edit"
                              fields={eventFields(classOptions, false)}
                              initial={{
                                title: item.title,
                                type: item.event.type,
                                audience: item.event.audience,
                                startDate: item.start,
                                endDate: item.end === item.start ? "" : item.end,
                                startTime: item.startTime ?? "",
                                endTime: item.endTime ?? "",
                                location: item.location ?? "",
                                classIds: item.event.classIds.join(","),
                                description: item.description ?? "",
                              }}
                              action={updateSchoolEvent.bind(null, item.id)}
                            />
                            <ConfirmActionButton label={`Remove ${item.title}`} confirmMessage={`Remove "${item.title}" from the calendar?`} action={deleteSchoolEvent.bind(null, item.id)} />
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
