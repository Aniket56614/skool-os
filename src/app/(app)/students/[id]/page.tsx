import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { StudentForm } from "@/components/students/student-form";
import { StudentStatusControl } from "@/components/students/student-status-control";
import { ConfirmActionButton } from "@/components/transport/confirm-action-button";
import { deleteStudent } from "@/actions/students";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { ProfilePhotoUploader } from "@/components/shared/profile-photo-uploader";
import { Badge } from "@/components/ui/badge";
import { differenceInYears } from "date-fns";
import { computeMonthlySummary } from "@/lib/attendance-stats";
import { outstandingAmount, payableAmount } from "@/lib/fees";
import { summariseReportCard } from "@/lib/grading";
import { gradingPolicy } from "@/lib/exam-access";
import { studentTrend } from "@/lib/exam-trend";
import { ExamTrend } from "@/components/exams/exam-trend";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/shared/panel";
import { StatusBadge, humanizeStatus } from "@/components/shared/status-badge";
import {
  DetailList,
  Meter,
  ProfileBackLink,
  ProfileControl,
  ProfileIdCard,
  ProfileLayout,
  ProfileMetric,
  SegmentBar,
  formatProfileDate,
} from "@/components/shared/profile";
import { BookUser, CalendarCheck, ChevronRight, ClipboardList, IdCard, Mail, Phone, ScrollText, ShieldAlert, Users, Wallet } from "lucide-react";
import { PhoneText } from "@/components/shared/phone-text";
import { PortalAccessButton } from "@/components/students/portal-access-button";

const portalLogin = (user: { id: string; email: string; lastLoginAt: Date | null } | null) =>
  user ? { userId: user.id, email: user.email, lastLoginAt: user.lastLoginAt?.toISOString() ?? null } : null;

export default async function StudentProfilePage({ params }: PageProps<"/students/[id]">) {
  const session = await requirePermission("students.view");
  if (!session.schoolId) return null;
  const { id } = await params;

  const student = await prisma.student.findFirst({
    where: { id, schoolId: session.schoolId },
    include: {
      class: true,
      section: true,
      house: true,
      user: { select: { id: true, email: true, lastLoginAt: true } },
      guardians: { include: { guardian: { include: { user: { select: { id: true, email: true, lastLoginAt: true } } } } } },
    },
  });
  if (!student) notFound();

  const canManage = roleCan(session, "students.manage");
  const canIssueCertificates = roleCan(session, "certificates.manage");
  // The conduct page itself limits teachers to the students they teach.
  const canSeeConduct = roleCan(session, "conduct.record");

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setUTCDate(thirtyDaysAgo.getUTCDate() - 30);

  const [classes, sections, houses, recentAttendance] = await Promise.all([
    prisma.schoolClass.findMany({ where: { schoolId: session.schoolId }, orderBy: { order: "asc" } }),
    prisma.section.findMany({ where: { schoolId: session.schoolId }, orderBy: { name: "asc" } }),
    prisma.house.findMany({ where: { schoolId: session.schoolId }, orderBy: { name: "asc" } }),
    roleCan(session, "attendance.student.view")
      ? prisma.studentAttendance.findMany({
          where: { schoolId: session.schoolId, studentId: id, date: { gte: thirtyDaysAgo } },
          orderBy: { date: "desc" },
        })
      : Promise.resolve([]),
  ]);

  const attendanceSummary = computeMonthlySummary(recentAttendance);

  // Fees and exam results are summarised here so a student found by name has
  // everything on one page; the full ledger/report card stay on their own pages.
  const canViewFees = roleCan(session, "fees.view");
  // Same staff gate as the report card page, so every link here opens.
  const canViewExams = roleCan(session, "exams.manage") || roleCan(session, "exams.enterMarks");

  const [feeItems, exams, policy] = await Promise.all([
    canViewFees
      ? prisma.studentFeeItem.findMany({ where: { schoolId: session.schoolId, studentId: id } })
      : Promise.resolve([]),
    canViewExams
      ? prisma.exam.findMany({
          where: {
            schoolId: session.schoolId,
            status: { not: "DRAFT" },
            subjects: { some: { classId: student.classId } },
          },
          include: {
            subjects: {
              where: { classId: student.classId },
              include: { subject: true, marks: { where: { studentId: id } } },
            },
          },
          orderBy: { startDate: "desc" },
          take: 8,
        })
      : Promise.resolve([]),
    gradingPolicy(session.schoolId),
  ]);
  const trend = studentTrend(exams, policy);

  const feeSummary = {
    payable: feeItems.reduce((sum, i) => sum + payableAmount(i), 0),
    paid: feeItems.reduce((sum, i) => sum + Number(i.paidAmount), 0),
    outstanding: feeItems.reduce((sum, i) => sum + outstandingAmount(i), 0),
    overdueCount: feeItems.filter((i) => i.status === "OVERDUE").length,
  };

  const examResults = exams.map((exam) => {
    const hasMarks = exam.subjects.some((s) => s.marks.length > 0);
    const summary = summariseReportCard(
      exam.subjects.map((s) => {
        const mark = s.marks[0] ?? null;
        return {
          subjectName: s.subject.name,
          maxMarks: Number(s.maxMarks),
          passingMarks: Number(s.passingMarks),
          mark: mark && {
            isAbsent: mark.isAbsent,
            isExempt: mark.isExempt,
            marksObtained: mark.marksObtained !== null ? Number(mark.marksObtained) : null,
          },
        };
      }),
      policy
    );
    return { id: exam.id, name: exam.name, status: exam.status, hasMarks, ...summary };
  });

  const name = `${student.firstName} ${student.lastName}`;
  const canViewAttendance = roleCan(session, "attendance.student.view");
  const latestResult = examResults.find((e) => e.hasMarks);
  const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
  const lowAttendance = attendanceSummary.percentage !== null && attendanceSummary.percentage < 75;
  // Portrait ID-card photo; an opaque tint so the dotted band never shows through initials.
  const avatarClass = "h-30 w-24 rounded-2xl text-2xl ring-4 ring-card bg-[color-mix(in_oklch,var(--tone)_16%,var(--card))]";

  return (
    <div>
      <ProfileBackLink href="/students" label="All students" />

      <ProfileLayout
        card={
          <ProfileIdCard
            photo={
              canManage ? (
                <ProfilePhotoUploader stacked name={name} photoUrl={student.photoUrl} target={{ kind: "student", id: student.id }} avatarClassName={avatarClass} />
              ) : (
                <PersonAvatar name={name} photoUrl={student.photoUrl} size="lg" className={avatarClass} />
              )
            }
            name={name}
            subtitle={`${student.class.name}-${student.section.name}`}
            chips={
              <>
                <StatusBadge status={student.status} />
                <Badge variant="outline">Adm. {student.admissionNumber}</Badge>
              </>
            }
            facts={[
              { label: "Age", value: `${differenceInYears(new Date(), student.dob)} years` },
              { label: "Gender", value: humanizeStatus(student.gender) },
              { label: "Roll no.", value: student.rollNumber },
              { label: "House", value: student.house?.name },
              { label: "Blood group", value: student.bloodGroup },
              { label: "Admitted", value: formatProfileDate(student.admissionDate) },
            ]}
            footer={
              canManage || canIssueCertificates || canSeeConduct ? (
                <>
                  {canManage ? (
                    <>
                      <ProfileControl label="Status">
                        <StudentStatusControl studentId={student.id} currentStatus={student.status} />
                      </ProfileControl>
                      <ProfileControl label="Delete">
                        <ConfirmActionButton
                          label={`Delete ${student.firstName} ${student.lastName}`}
                          confirmMessage={`Permanently delete ${student.firstName} ${student.lastName}? Only possible for a student added by mistake, with no attendance, marks, fees paid or other history. Guardians not shared with a sibling are removed too.`}
                          action={deleteStudent.bind(null, student.id)}
                          redirectTo="/students"
                        />
                      </ProfileControl>
                      <div className="space-y-1.5">
                        <span className="text-[0.8125rem] text-muted-foreground">Student login</span>
                        <PortalAccessButton
                          studentId={student.id}
                          target={{ kind: "student" }}
                          login={portalLogin(student.user)}
                          hasEmail={!!student.email}
                        />
                      </div>
                    </>
                  ) : null}
                  <div className="grid grid-cols-2 gap-2">
                    {canManage ? (
                      <Button asChild variant="outline" size="sm">
                        <Link href={`/students/id-cards?student=${student.id}`}>
                          <IdCard className="h-4 w-4" /> ID card
                        </Link>
                      </Button>
                    ) : null}
                    {canIssueCertificates ? (
                      <Button asChild variant="outline" size="sm">
                        <Link href={`/certificates?adm=${encodeURIComponent(student.admissionNumber)}`}>
                          <ScrollText className="h-4 w-4" /> Certificate
                        </Link>
                      </Button>
                    ) : null}
                    {canSeeConduct ? (
                      <Button asChild variant="outline" size="sm">
                        <Link href={`/conduct?student=${student.id}`}>
                          <ShieldAlert className="h-4 w-4" /> Conduct
                        </Link>
                      </Button>
                    ) : null}
                  </div>
                </>
              ) : undefined
            }
          />
        }
      >
        <Tabs defaultValue="overview">
          <TabsList>
            <TabsTrigger value="overview">Overview</TabsTrigger>
            {canManage ? <TabsTrigger value="edit">Edit details</TabsTrigger> : null}
          </TabsList>

          <TabsContent value="overview" className="mt-3 space-y-5">
            {canViewAttendance || canViewFees || canViewExams ? (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {canViewAttendance ? (
                  <ProfileMetric
                    index={0}
                    icon={CalendarCheck}
                    label="Attendance"
                    value={attendanceSummary.percentage !== null ? `${attendanceSummary.percentage}%` : "—"}
                    tone={lowAttendance ? "rose" : undefined}
                    detail={
                      recentAttendance.length > 0
                        ? `${attendanceSummary.counts.PRESENT} of ${recentAttendance.length} days present, last 30 days`
                        : "Nothing marked in the last 30 days"
                    }
                  >
                    {attendanceSummary.percentage !== null ? (
                      <Meter label="Attendance" value={attendanceSummary.percentage} tone={lowAttendance ? "rose" : "emerald"} />
                    ) : null}
                  </ProfileMetric>
                ) : null}

                {canViewFees ? (
                  <ProfileMetric
                    index={1}
                    icon={Wallet}
                    label="Fees outstanding"
                    value={feeItems.length > 0 ? rupees(feeSummary.outstanding) : "—"}
                    tone={feeSummary.overdueCount > 0 ? "rose" : undefined}
                    detail={
                      feeItems.length === 0
                        ? "No fees assigned yet"
                        : feeSummary.overdueCount > 0
                          ? `${feeSummary.overdueCount} overdue, ${rupees(feeSummary.paid)} of ${rupees(feeSummary.payable)} paid`
                          : `${rupees(feeSummary.paid)} of ${rupees(feeSummary.payable)} paid`
                    }
                  >
                    {feeSummary.payable > 0 ? (
                      <Meter label="Fees paid" value={(feeSummary.paid / feeSummary.payable) * 100} />
                    ) : null}
                  </ProfileMetric>
                ) : null}

                {canViewExams ? (
                  <ProfileMetric
                    index={2}
                    icon={ClipboardList}
                    label="Latest exam"
                    value={latestResult ? `${latestResult.overallPercentage.toFixed(1)}%` : "—"}
                    tone={latestResult && latestResult.status === "COMPLETED" && !latestResult.overallPassed ? "rose" : undefined}
                    detail={latestResult ? `${latestResult.name}, grade ${latestResult.overallGrade}` : "No marks entered yet"}
                  >
                    {latestResult ? <Meter label="Latest exam score" value={latestResult.overallPercentage} /> : null}
                  </ProfileMetric>
                ) : null}
              </div>
            ) : null}

            {canViewAttendance ? (
              <Panel icon={CalendarCheck} title="Attendance" description="Last 30 days">
                {recentAttendance.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No attendance recorded in the last 30 days.</p>
                ) : (
                  <SegmentBar
                    label="Attendance, last 30 days"
                    segments={[
                      { label: "Present", value: attendanceSummary.counts.PRESENT, tone: "emerald" },
                      { label: "Late", value: attendanceSummary.counts.LATE, tone: "amber" },
                      { label: "Half day", value: attendanceSummary.counts.HALF_DAY, tone: "cyan" },
                      { label: "Leave", value: attendanceSummary.counts.LEAVE, tone: "violet" },
                      { label: "Absent", value: attendanceSummary.counts.ABSENT, tone: "rose" },
                    ]}
                  />
                )}
              </Panel>
            ) : null}

            {canViewFees ? (
              <Panel
                icon={Wallet}
                title="Fees"
                action={
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/fees/students/${student.id}`}>Open fee ledger</Link>
                  </Button>
                }
              >
                {feeItems.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No fees assigned yet.</p>
                ) : (
                  <DetailList
                    className="grid-cols-2 sm:grid-cols-4"
                    items={[
                      { label: "Total payable", value: rupees(feeSummary.payable) },
                      { label: "Paid", value: rupees(feeSummary.paid) },
                      { label: "Outstanding", value: rupees(feeSummary.outstanding) },
                      { label: "Overdue items", value: String(feeSummary.overdueCount) },
                    ]}
                  />
                )}
              </Panel>
            ) : null}

            {canViewExams ? (
              <>
              {trend.points.length > 1 ? (
                <Panel icon={ClipboardList} title="Progress across exams" description="Overall % per exam, and each subject" flush>
                  <ExamTrend points={trend.points} subjects={trend.subjects} passPercent={policy.passPercent} />
                </Panel>
              ) : null}
              <Panel icon={ClipboardList} title="Exam results" description="Most recent exams" flush>
                {examResults.length === 0 ? (
                  <p className="p-4 text-sm text-muted-foreground sm:p-5">No exams scheduled for this class yet.</p>
                ) : (
                  <ul className="divide-y">
                    {examResults.map((exam) => (
                      <li key={exam.id}>
                        <Link
                          href={`/exams/${exam.id}/report-card/${student.id}`}
                          className="group/exam row-fx flex items-center gap-4 px-4 py-3.5 hover:bg-accent/35 sm:px-5"
                        >
                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-sm font-medium">{exam.name}</p>
                              {exam.hasMarks && exam.status === "COMPLETED" ? (
                                <StatusBadge
                                  status={exam.overallPassed ? "PASSED" : "FAILED"}
                                  label={exam.overallPassed ? "Pass" : "Fail"}
                                  tone={exam.overallPassed ? "emerald" : "rose"}
                                />
                              ) : null}
                            </div>
                            {exam.hasMarks ? (
                              <div className="flex items-center gap-3">
                                <Meter label={`${exam.name} score`} value={exam.overallPercentage} tone={exam.overallPassed ? "primary" : "rose"} />
                                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                                  {exam.totalObtained}/{exam.totalMax}, {exam.overallPercentage.toFixed(1)}%, {exam.overallGrade}
                                </span>
                              </div>
                            ) : (
                              <p className="text-xs text-subtle-foreground">Marks not entered yet</p>
                            )}
                          </div>
                          <span className="hidden shrink-0 items-center gap-1 text-xs text-muted-foreground transition-colors group-hover/exam:text-foreground sm:flex">
                            Report card
                            <ChevronRight className="size-3.5 transition-transform duration-300 ease-snappy group-hover/exam:translate-x-0.5" />
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
              </>
            ) : null}

            <Panel icon={Users} title="Parents and guardians">
              {student.guardians.length === 0 ? (
                <p className="text-sm text-muted-foreground">No guardians on record.</p>
              ) : (
                <ul className="grid gap-3 sm:grid-cols-2">
                  {student.guardians.map((sg) => {
                    const guardianName = `${sg.guardian.firstName} ${sg.guardian.lastName}`;
                    return (
                      <li key={sg.id} className="flex min-w-0 gap-3 rounded-lg border bg-surface p-3.5">
                        <PersonAvatar name={guardianName} className="size-10 text-xs" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-sm font-medium">{guardianName}</p>
                            {sg.isPrimary ? <Badge>Primary</Badge> : null}
                          </div>
                          <p className="text-xs text-subtle-foreground">{sg.guardian.relation}</p>
                          <div className="mt-2 flex flex-col gap-1 text-[0.8125rem]">
                            <a href={`tel:${sg.guardian.phone}`} className="inline-flex w-fit items-center gap-1.5 text-muted-foreground transition-colors hover:text-primary">
                              <Phone className="size-3.5" /> <PhoneText phone={sg.guardian.phone} />
                            </a>
                            {sg.guardian.email ? (
                              <a href={`mailto:${sg.guardian.email}`} className="inline-flex max-w-full items-center gap-1.5 text-muted-foreground transition-colors hover:text-primary">
                                <Mail className="size-3.5 shrink-0" /> <span className="truncate">{sg.guardian.email}</span>
                              </a>
                            ) : null}
                          </div>
                          {canManage ? (
                            <div className="mt-3 border-t pt-3">
                              <PortalAccessButton
                                studentId={student.id}
                                target={{ kind: "guardian", guardianId: sg.guardian.id }}
                                login={portalLogin(sg.guardian.user)}
                                hasEmail={!!sg.guardian.email}
                              />
                            </div>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>

            <Panel icon={BookUser} title="Contact and records">
              <DetailList
                items={[
                  { label: "Phone", value: student.phone ? <PhoneText phone={student.phone} /> : null },
                  { label: "Email", value: student.email },
                  { label: "Address", value: student.address, wide: true },
                  { label: "Emergency contact", value: student.emergencyContactName },
                  { label: "Emergency phone", value: student.emergencyContactPhone ? <PhoneText phone={student.emergencyContactPhone} /> : null },
                  { label: "Admission no.", value: student.admissionNumber },
                  { label: "Date of birth", value: formatProfileDate(student.dob) },
                ]}
              />
            </Panel>
          </TabsContent>

          {canManage ? (
            <TabsContent value="edit" className="mt-3">
              <StudentForm
                classes={classes.map((c) => ({ id: c.id, name: c.name }))}
                sections={sections.map((s) => ({ id: s.id, name: s.name, classId: s.classId }))}
                houses={houses.map((h) => ({ id: h.id, name: h.name }))}
                student={{
                  id: student.id,
                  admissionNumber: student.admissionNumber,
                  firstName: student.firstName,
                  lastName: student.lastName,
                  dob: student.dob,
                  gender: student.gender,
                  classId: student.classId,
                  sectionId: student.sectionId,
                  rollNumber: student.rollNumber ?? undefined,
                  houseId: student.houseId ?? undefined,
                  admissionDate: student.admissionDate,
                  status: student.status,
                  phone: student.phone ?? undefined,
                  email: student.email ?? undefined,
                  address: student.address ?? undefined,
                  bloodGroup: student.bloodGroup ?? undefined,
                  emergencyContactName: student.emergencyContactName ?? undefined,
                  emergencyContactPhone: student.emergencyContactPhone ?? undefined,
                  guardians: student.guardians.map((sg) => ({
                    guardianId: sg.guardian.id,
                    firstName: sg.guardian.firstName,
                    lastName: sg.guardian.lastName,
                    relation: sg.guardian.relation,
                    phone: sg.guardian.phone,
                    email: sg.guardian.email ?? undefined,
                    occupation: sg.guardian.occupation ?? undefined,
                    isPrimary: sg.isPrimary,
                  })),
                }}
              />
            </TabsContent>
          ) : null}
        </Tabs>
      </ProfileLayout>
    </div>
  );
}
