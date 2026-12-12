import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { PtmBooking, PtmSession } from "@prisma/client";
import { requireUser } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { familyStudents } from "@/lib/family";
import { PTM_STATUS_LABELS, sessionIncludes, slotTimes } from "@/lib/ptm";
import { displayTime, longDay, schoolToday } from "@/lib/school-day";
import { bookPtmSlot, cancelPtmBooking, deletePtmSession, remindUnbookedFamilies, savePtmOutcome, setPtmBookingOpen, updatePtmSession } from "@/actions/ptm";
import { ptmSessionFields } from "@/components/ptm/session-fields";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink } from "@/components/shared/profile";
import { Panel } from "@/components/shared/panel";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { FormDialog } from "@/components/transport/form-dialog";
import { ConfirmActionButton } from "@/components/transport/confirm-action-button";
import { RunActionButton } from "@/components/library/run-action-button";
import { PtmSlotPicker } from "@/components/ptm/slot-picker";
import { PtmAttendanceButtons } from "@/components/ptm/booking-controls";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { CalendarClock, Handshake, MessageSquareText, Users } from "lucide-react";

type Student = { id: string; firstName: string; lastName: string; photoUrl: string | null; rollNumber: string | null; sectionLabel: string };

export default async function PtmSessionPage({ params, searchParams }: PageProps<"/ptm/[id]">) {
  const session = await requireUser();
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;
  const { id } = await params;
  const sp = await searchParams;
  const canManage = roleCan(session, "ptm.manage");
  const canConduct = roleCan(session, "ptm.conduct");
  const canBook = roleCan(session, "ptm.book");
  if (!canManage && !canConduct && !canBook) redirect("/dashboard?error=forbidden");

  const [row, allSections] = await Promise.all([
    prisma.ptmSession.findFirst({ where: { id, schoolId }, include: { bookings: true } }),
    canManage ? prisma.section.findMany({ where: { schoolId }, include: { class: true }, orderBy: [{ class: { order: "asc" } }, { name: "asc" }] }) : Promise.resolve([]),
  ]);
  if (!row) notFound();
  const today = schoolToday();
  const isPast = row.date < today;
  const isDayOrAfter = row.date <= today;
  const slots = slotTimes(row.startTime, row.endTime, row.slotMinutes).map((t) => ({ time: t, label: displayTime(t) }));

  const header = (
    <>
      <ProfileBackLink href="/ptm" label="All meetings" />
      <PageHeader
        icon={Handshake}
        title={row.title}
        description={`${longDay(row.date)} · ${displayTime(row.startTime)} – ${displayTime(row.endTime)} · ${row.slotMinutes} minutes per family`}
        actions={
          canManage ? (
            <>
              {!isPast ? (
                <FormDialog
                  title="Edit meeting"
                  mode="edit"
                  fields={ptmSessionFields(allSections, { askToNotify: false })}
                  initial={{
                    title: row.title,
                    date: row.date.toISOString().slice(0, 10),
                    startTime: row.startTime,
                    endTime: row.endTime,
                    slotMinutes: String(row.slotMinutes),
                    sectionIds: row.sectionIds.join(","),
                    instructions: row.instructions ?? "",
                  }}
                  action={updatePtmSession.bind(null, row.id)}
                />
              ) : null}
              {!isPast ? <RunActionButton label="Remind families" pendingLabel="Sending…" action={remindUnbookedFamilies.bind(null, row.id)} confirmMessage="Send a reminder to every family that hasn't booked yet?" /> : null}
              {!isPast ? <RunActionButton label={row.bookingOpen ? "Close booking" : "Reopen booking"} action={setPtmBookingOpen.bind(null, row.id, !row.bookingOpen)} /> : null}
              <ConfirmActionButton label="Delete meeting" confirmMessage={`Delete ${row.title} and all ${row.bookings.length} bookings?${!isPast && row.bookings.length > 0 ? " Families who booked will be told it's cancelled." : ""}`} action={deletePtmSession.bind(null, row.id)} redirectTo="/ptm" />
            </>
          ) : null
        }
      />
      {row.instructions ? <p className="surface mb-5 px-4 py-3 text-sm whitespace-pre-line text-muted-foreground sm:px-5">{row.instructions}</p> : null}
    </>
  );

  // Parents: one card per child with their booking or the free times.
  if (canBook && !canManage && !canConduct) {
    const children = (await familyStudents(session)).filter((c) => sessionIncludes(row, c.sectionId));
    const teachers = await prisma.staff.findMany({ where: { id: { in: children.flatMap((c) => (c.classTeacherId ? [c.classTeacherId] : [])) } }, select: { id: true, firstName: true, lastName: true } });
    const teacherName = new Map(teachers.map((t) => [t.id, `${t.firstName} ${t.lastName}`]));
    return (
      <div>
        {header}
        {children.length === 0 ? (
          <EmptyState icon={Handshake} title="This meeting isn't for your child's class" />
        ) : (
          <div className="space-y-4">
            {children.map((c) => {
              const booking = row.bookings.find((b) => b.studentId === c.id);
              const taken = row.bookings.filter((b) => b.staffId === c.classTeacherId && b.studentId !== c.id).map((b) => b.slotTime);
              const teacher = c.classTeacherId ? teacherName.get(c.classTeacherId) : null;
              return (
                <Panel key={c.id} icon={Users} title={`${c.firstName} ${c.lastName}`} description={`${c.className}-${c.sectionName}${teacher ? ` · with ${teacher}` : ""}`}>
                  <div className="space-y-3 pb-4">
                    {!teacher ? (
                      <p className="text-sm text-muted-foreground">This class has no class teacher yet. Please contact the school office.</p>
                    ) : booking ? (
                      <div className="space-y-2">
                        <p className="text-sm">
                          Your meeting is at <span className="font-semibold text-foreground">{displayTime(booking.slotTime)}</span>
                          {booking.status !== "BOOKED" ? <StatusBadge status={booking.status} className="ml-2" /> : null}
                        </p>
                        {booking.parentNote ? <p className="text-sm text-muted-foreground">You asked about: “{booking.parentNote}”</p> : null}
                        {booking.teacherNote ? (
                          <div className="rounded-lg border bg-muted/30 p-3">
                            <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                              <MessageSquareText className="h-3.5 w-3.5" /> Notes from {teacher}
                            </p>
                            <p className="text-sm whitespace-pre-line text-foreground">{booking.teacherNote}</p>
                          </div>
                        ) : null}
                        {booking.status === "BOOKED" && !isPast ? (
                          <div className="space-y-3 pt-1">
                            {row.bookingOpen ? (
                              <details className="group">
                                <summary className="cursor-pointer text-sm text-primary">Change the time</summary>
                                <div className="pt-3">
                                  <PtmSlotPicker sessionId={row.id} studentId={c.id} slots={slots} taken={taken} current={booking.slotTime} withNote={false} />
                                </div>
                              </details>
                            ) : null}
                            <RunActionButton label="Cancel booking" action={cancelPtmBooking.bind(null, booking.id)} confirmMessage="Cancel this meeting? The time will be offered to other families." />
                          </div>
                        ) : null}
                      </div>
                    ) : isPast ? (
                      <p className="text-sm text-muted-foreground">You didn&apos;t book a time for this meeting.</p>
                    ) : !row.bookingOpen ? (
                      <p className="text-sm text-muted-foreground">Booking has closed. Please message the class teacher if you still need a time.</p>
                    ) : (
                      <PtmSlotPicker sessionId={row.id} studentId={c.id} slots={slots} taken={taken} />
                    )}
                  </div>
                </Panel>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // Staff: class teachers and the sections in this meeting.
  const sections = await prisma.section.findMany({
    where: { schoolId, ...(row.sectionIds.length ? { id: { in: row.sectionIds } } : {}) },
    include: { class: true, classTeacher: { select: { id: true, firstName: true, lastName: true } }, students: { where: { status: "ACTIVE" }, select: { id: true, firstName: true, lastName: true, photoUrl: true, rollNumber: true }, orderBy: [{ rollNumber: "asc" }, { firstName: "asc" }] } },
    orderBy: [{ class: { order: "asc" } }, { name: "asc" }],
  });

  const teacherIds = [...new Set(sections.flatMap((s) => (s.classTeacher ? [s.classTeacher.id] : [])))];
  const requested = typeof sp.teacher === "string" ? sp.teacher : null;
  const scheduleFor = canManage ? (requested && teacherIds.includes(requested) ? requested : null) : session.staffId;

  const studentsOf = (staffId: string): Student[] =>
    sections.filter((s) => s.classTeacher?.id === staffId).flatMap((s) => s.students.map((st) => ({ ...st, sectionLabel: `${s.class.name}-${s.name}` })));

  return (
    <div>
      {header}
      {canManage ? (
        <Panel flush icon={Users} title="Classes" description={`${row.bookings.length} of ${sections.reduce((n, s) => n + s.students.length, 0)} students booked`} className="mb-5">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Class</TableHead>
                <TableHead>Class teacher</TableHead>
                <TableHead className="text-right">Booked</TableHead>
                <TableHead className="text-right">{isDayOrAfter ? "Came" : "Not booked"}</TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">Schedule</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sections.map((s) => {
                const ids = new Set(s.students.map((st) => st.id));
                const booked = row.bookings.filter((b) => ids.has(b.studentId));
                return (
                  <TableRow key={s.id}>
                    <TableCell className="font-medium">
                      {s.class.name}-{s.name}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{s.classTeacher ? `${s.classTeacher.firstName} ${s.classTeacher.lastName}` : <span className="text-amber">No class teacher</span>}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {booked.length}/{s.students.length}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{isDayOrAfter ? booked.filter((b) => b.status === "ATTENDED").length : s.students.length - booked.length}</TableCell>
                    <TableCell className="text-right">
                      {s.classTeacher ? (
                        <Button asChild variant="ghost" size="sm">
                          <Link href={`/ptm/${row.id}?teacher=${s.classTeacher.id}#schedule`}>Schedule</Link>
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Panel>
      ) : null}

      {scheduleFor ? (
        <TeacherSchedule
          row={row}
          slots={slots}
          students={studentsOf(scheduleFor)}
          bookings={row.bookings.filter((b) => b.staffId === scheduleFor)}
          teacherName={(() => {
            const t = sections.find((s) => s.classTeacher?.id === scheduleFor)?.classTeacher;
            return t ? `${t.firstName} ${t.lastName}` : "";
          })()}
          isPast={isPast}
          isDayOrAfter={isDayOrAfter}
          own={scheduleFor === session.staffId}
        />
      ) : canManage ? (
        <p className="text-sm text-muted-foreground">Open a class teacher&apos;s schedule to see their bookings or book on a family&apos;s behalf.</p>
      ) : (
        <EmptyState icon={Handshake} title="You're not a class teacher for this meeting" />
      )}
    </div>
  );
}

function TeacherSchedule({
  row,
  slots,
  students,
  bookings,
  teacherName,
  isPast,
  isDayOrAfter,
  own,
}: {
  row: PtmSession;
  slots: { time: string; label: string }[];
  students: Student[];
  bookings: PtmBooking[];
  teacherName: string;
  isPast: boolean;
  isDayOrAfter: boolean;
  own: boolean;
}) {
  const byId = new Map(students.map((s) => [s.id, s]));
  const bySlot = new Map(bookings.map((b) => [b.slotTime, b]));
  const unbooked = students.filter((s) => !bookings.some((b) => b.studentId === s.id));
  const freeSlots = slots.filter((s) => !bySlot.has(s.time));
  const came = bookings.filter((b) => b.status === "ATTENDED").length;

  return (
    <div id="schedule" className="scroll-mt-24 space-y-5">
      <Panel
        flush
        icon={CalendarClock}
        title={own ? "Your schedule" : `${teacherName}'s schedule`}
        description={`${bookings.length} booked${isDayOrAfter ? ` · ${came} came` : ""} · ${freeSlots.length} free`}
        action={
          !isPast && unbooked.length && freeSlots.length ? (
            <FormDialog
              title="Book for a family"
              mode="add"
              addLabel="Book for a family"
              submitLabel="Book"
              fields={[
                { name: "studentId", label: "Student", type: "select", required: true, options: unbooked.map((s) => ({ value: s.id, label: `${s.firstName} ${s.lastName} (${s.sectionLabel})` })) },
                { name: "slotTime", label: "Time", type: "select", required: true, options: freeSlots.map((s) => ({ value: s.time, label: s.label })) },
              ]}
              initial={{ studentId: unbooked[0].id, slotTime: freeSlots[0].time }}
              action={bookPtmSlot.bind(null, row.id)}
            />
          ) : null
        }
      >
        {bookings.length === 0 ? (
          <EmptyState bordered={false} icon={CalendarClock} title="No families booked yet" description={isPast ? undefined : "Bookings appear here as families pick a time."} />
        ) : (
          <ul className="divide-y">
            {slots
              .filter((s) => bySlot.has(s.time))
              .map((s) => {
                const b = bySlot.get(s.time)!;
                const st = byId.get(b.studentId);
                const name = st ? `${st.firstName} ${st.lastName}` : "Student";
                return (
                  <li key={s.time} className="flex flex-col gap-3 px-4 py-3.5 sm:px-5 lg:flex-row lg:items-start lg:gap-6">
                    <div className="flex min-w-0 flex-1 gap-3">
                      <span className="w-16 shrink-0 pt-1 text-sm font-semibold tabular-nums text-foreground">{s.label}</span>
                      <PersonAvatar name={name} photoUrl={st?.photoUrl ?? null} />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="font-medium text-foreground">
                          {name}
                          {b.status !== "BOOKED" ? <StatusBadge status={b.status} className="ml-2" /> : null}
                        </p>
                        <p className="text-xs text-subtle-foreground">
                          {st?.sectionLabel}
                          {st?.rollNumber ? ` · Roll ${st.rollNumber}` : ""}
                        </p>
                        {b.parentNote ? <p className="text-sm text-muted-foreground">Family wants to discuss: “{b.parentNote}”</p> : null}
                        {b.teacherNote ? <p className="text-sm whitespace-pre-line text-foreground">Notes: {b.teacherNote}</p> : null}
                      </div>
                    </div>
                    <div className="flex flex-col gap-2 lg:w-64 lg:shrink-0">
                      <PtmAttendanceButtons bookingId={b.id} status={b.status} disabled={!isDayOrAfter} />
                      <div className="grid grid-cols-2 gap-1.5">
                        <FormDialog
                          title={`Meeting notes · ${name}`}
                          mode="edit"
                          triggerLabel={b.teacherNote ? "Edit notes" : "Add notes"}
                          fields={[{ name: "teacherNote", label: "What you discussed", type: "textarea", hint: "The family can read these notes in the app." }]}
                          initial={{ teacherNote: b.teacherNote ?? "" }}
                          action={savePtmOutcome.bind(null, b.id)}
                        />
                        {b.status === "BOOKED" && !isPast ? <RunActionButton label="Cancel" action={cancelPtmBooking.bind(null, b.id)} confirmMessage={`Cancel ${name}'s meeting?`} /> : null}
                      </div>
                    </div>
                  </li>
                );
              })}
          </ul>
        )}
      </Panel>
      {unbooked.length ? (
        <Panel title={isPast ? "Didn't book" : "Not booked yet"} description={`${unbooked.length} student${unbooked.length === 1 ? "" : "s"}`}>
          <p className="pb-4 text-sm text-pretty text-muted-foreground">{unbooked.map((s) => `${s.firstName} ${s.lastName}`).join(", ")}</p>
        </Panel>
      ) : null}
      {!isDayOrAfter ? <p className="text-xs text-muted-foreground">You can mark who came from {longDay(row.date)}. {PTM_STATUS_LABELS.NO_SHOW} is for families who booked but didn&apos;t turn up.</p> : null}
    </div>
  );
}
