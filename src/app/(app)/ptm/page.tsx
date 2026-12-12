import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { familyStudents } from "@/lib/family";
import { sessionIncludes } from "@/lib/ptm";
import { displayTime, longDay, schoolToday } from "@/lib/school-day";
import { createPtmSession } from "@/actions/ptm";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { FormDialog } from "@/components/transport/form-dialog";
import { ptmSessionFields } from "@/components/ptm/session-fields";
import { ArrowUpRight, CalendarClock, Handshake } from "lucide-react";

export default async function PtmPage() {
  const session = await requireUser();
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;
  const canManage = roleCan(session, "ptm.manage");
  const canConduct = roleCan(session, "ptm.conduct");
  const canBook = roleCan(session, "ptm.book");
  if (!canManage && !canConduct && !canBook) redirect("/dashboard?error=forbidden");
  const today = schoolToday();

  const [sessions, sections, children, mySections] = await Promise.all([
    prisma.ptmSession.findMany({
      where: { schoolId },
      orderBy: { date: "desc" },
      take: 40,
      include: { bookings: { select: { studentId: true, staffId: true, status: true, slotTime: true } } },
    }),
    canManage
      ? prisma.section.findMany({ where: { schoolId }, include: { class: true }, orderBy: [{ class: { order: "asc" } }, { name: "asc" }] })
      : Promise.resolve([]),
    canBook ? familyStudents(session) : Promise.resolve([]),
    canConduct && session.staffId ? prisma.section.findMany({ where: { schoolId, classTeacherId: session.staffId }, include: { class: true } }) : Promise.resolve([]),
  ]);

  const sectionFields = ptmSessionFields(sections, { askToNotify: true });

  // What each viewer cares about: managers every session, teachers ones for their class, parents ones for their children.
  const visible = sessions.filter((s) => {
    if (canManage) return true;
    if (canConduct) return mySections.some((sec) => sessionIncludes(s, sec.id));
    return children.some((c) => sessionIncludes(s, c.sectionId));
  });
  const upcoming = visible.filter((s) => s.date >= today).reverse();
  const past = visible.filter((s) => s.date < today);

  const row = (s: (typeof sessions)[number]) => {
    const mine = canManage ? s.bookings : canConduct ? s.bookings.filter((b) => b.staffId === session.staffId) : s.bookings.filter((b) => children.some((c) => c.id === b.studentId));
    const attended = mine.filter((b) => b.status === "ATTENDED").length;
    const childBookings = canBook && !canManage ? children.filter((c) => sessionIncludes(s, c.sectionId)).map((c) => ({ c, b: s.bookings.find((b) => b.studentId === c.id) })) : [];
    return (
      <li key={s.id}>
        <Link href={`/ptm/${s.id}`} className="flex items-start justify-between gap-3 px-4 py-3.5 hover:bg-accent/40 sm:px-5">
          <div className="min-w-0 space-y-0.5">
            <p className="font-medium text-foreground">{s.title}</p>
            <p className="text-sm text-muted-foreground">
              {longDay(s.date)} · {displayTime(s.startTime)} – {displayTime(s.endTime)}
            </p>
            {childBookings.length ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {childBookings.map(({ c, b }) => (
                  <Badge key={c.id} variant="outline" className={b ? "border-emerald/40 text-emerald" : "border-amber/40 text-amber"}>
                    {c.firstName}: {b ? displayTime(b.slotTime) : "not booked"}
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-xs text-subtle-foreground">
                {mine.length} booked{s.date < today ? ` · ${attended} came` : ""}
                {!s.bookingOpen && s.date >= today ? " · booking closed" : ""}
              </p>
            )}
          </div>
          <ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />
        </Link>
      </li>
    );
  };

  return (
    <div>
      <PageHeader
        icon={Handshake}
        title="Parent–teacher meetings"
        description={canBook && !canManage ? "Book a time to meet your child's class teacher." : "Families book a slot with the class teacher; teachers record who came and what was discussed."}
        actions={
          canManage ? (
            <FormDialog title="Schedule a parent–teacher meeting" mode="add" addLabel="Schedule PTM" submitLabel="Schedule" fields={sectionFields} initial={{ slotMinutes: "10", startTime: "09:00", endTime: "12:00", notify: "yes" }} action={createPtmSession} />
          ) : null
        }
      />

      {canConduct && !canManage && mySections.length === 0 ? (
        <EmptyState icon={Handshake} title="You're not a class teacher" description="Families book meetings with their child's class teacher, so there's nothing for you to run here." />
      ) : (
        <div className="space-y-5">
          <Panel flush icon={CalendarClock} title="Coming up" description={upcoming.length ? `${upcoming.length} scheduled` : undefined}>
            {upcoming.length === 0 ? (
              <EmptyState bordered={false} icon={Handshake} title="No meetings scheduled" description={canManage ? "Schedule one and families will be asked to book." : "The school will let you know when one is planned."} />
            ) : (
              <ul className="divide-y">{upcoming.map(row)}</ul>
            )}
          </Panel>
          {past.length ? (
            <Panel flush title="Earlier meetings">
              <ul className="divide-y">{past.map(row)}</ul>
            </Panel>
          ) : null}
        </div>
      )}
      {canManage && sessions.some((s) => s.date < today && s.bookings.some((b) => b.status === "BOOKED")) ? (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
          <StatusBadge status="BOOKED" /> Some past meetings still have unmarked bookings. Ask class teachers to mark who came.
        </p>
      ) : null}
    </div>
  );
}
