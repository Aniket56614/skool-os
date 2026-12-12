import Link from "next/link";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/guard";
import type { SessionPayload } from "@/lib/auth/session";
import { ROLE_LABELS, roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { studentLeaveReviewScope } from "@/lib/student-leave";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/shared/page-header";
import { Panel } from "@/components/shared/panel";
import { EmptyState } from "@/components/shared/empty-state";
import { LeaveRequestDialog } from "@/components/leave/leave-request-dialog";
import { LeaveBalanceCards, type LeaveBalanceItem } from "@/components/leave/leave-balance-cards";
import { LeaveRequestList, type LeaveRequestListItem } from "@/components/leave/leave-request-list";
import { ReceivedLeaveList, type ReceivedLeaveItem } from "@/components/leave/received-leave-list";
import { StudentLeaveRequestDialog } from "@/components/leave/student-leave-request-dialog";
import { Button } from "@/components/ui/button";
import { Briefcase, CalendarRange, GraduationCap, History, Inbox, Settings, Wallet } from "lucide-react";

type View = "received" | "mine";
type StatusFilter = "pending" | "decided";

/** How many already-decided requests the "Decided" filter shows per section. */
const DECIDED_LIMIT = 50;

const toAttachments = (list: { id: string; fileName: string; fileUrl: string; fileSize: number | null }[]) =>
  list.map((a) => ({ id: a.id, fileName: a.fileName, fileUrl: a.fileUrl, fileSize: a.fileSize }));

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

export default async function LeavePage({ searchParams }: PageProps<"/leave">) {
  const session = await requireUser();
  if (!session.schoolId) return null;
  const sp = await searchParams;

  // Parents apply on behalf of their children. Students themselves never get
  // a leave page: the STUDENT role holds no leave permission, so it lands here.
  if (roleCan(session, "leave.applyStudent")) return <ParentLeaveView userId={session.userId} schoolId={session.schoolId} />;
  if (!roleCan(session, "leave.apply")) redirect("/dashboard?error=forbidden");

  const canReviewStaff = roleCan(session, "leave.approve");
  const canReviewStudents = roleCan(session, "leave.approveStudent");
  const isReviewer = canReviewStaff || canReviewStudents;
  const canApply = Boolean(session.staffId);

  // Reviewers open on the requests they've received; everyone else only has their own leave.
  const view: View = !isReviewer ? "mine" : sp.view === "mine" && canApply ? "mine" : "received";
  const status: StatusFilter = sp.status === "decided" ? "decided" : "pending";

  const leaveTypes = canApply
    ? await prisma.leaveType.findMany({ where: { schoolId: session.schoolId, isActive: true }, orderBy: { name: "asc" } })
    : [];

  const actions = (
    <>
      {roleCan(session, "leave.manage") ? (
        <Button asChild variant="outline" size="sm">
          <Link href="/leave/settings">
            <Settings className="h-4 w-4" /> Settings
          </Link>
        </Button>
      ) : null}
      {canApply ? <LeaveRequestDialog leaveTypes={leaveTypes.map((lt) => ({ id: lt.id, name: lt.name }))} /> : null}
    </>
  );

  return (
    <div>
      <PageHeader
        icon={CalendarRange}
        tone="violet"
        title="Leave"
        description={view === "received" ? "Leave requests sent to you for a decision." : "Your leave balance and request history."}
        actions={actions}
      >
        {isReviewer && canApply ? (
          <LinkTabs
            label="Leave view"
            value={view}
            options={[
              { value: "received", label: "Requests received", href: "/leave" },
              { value: "mine", label: "My leave", href: "/leave?view=mine" },
            ]}
          />
        ) : null}
      </PageHeader>

      {view === "received" ? (
        <ReceivedView session={session} status={status} canReviewStaff={canReviewStaff} canReviewStudents={canReviewStudents} />
      ) : canApply ? (
        <MyLeaveView
          schoolId={session.schoolId}
          staffId={session.staffId!}
          leaveTypes={leaveTypes}
          applyAction={<LeaveRequestDialog leaveTypes={leaveTypes.map((lt) => ({ id: lt.id, name: lt.name }))} />}
        />
      ) : (
        <EmptyState icon={Inbox} title="No staff profile" description="Your account isn't linked to a staff profile." />
      )}
    </div>
  );
}

async function ReceivedView({
  session,
  status,
  canReviewStaff,
  canReviewStudents,
}: {
  session: SessionPayload;
  status: StatusFilter;
  canReviewStaff: boolean;
  canReviewStudents: boolean;
}) {
  const schoolId = session.schoolId!;
  const pending = status === "pending";
  const statusWhere = pending ? { status: "PENDING" as const } : { status: { in: ["APPROVED" as const, "REJECTED" as const] } };
  const orderBy = pending ? { createdAt: "asc" as const } : { reviewedAt: "desc" as const };
  const take = pending ? undefined : DECIDED_LIMIT;

  const [staffRequests, studentRequests, staffPendingCount, studentPendingCount] = await Promise.all([
    canReviewStaff
      ? prisma.leaveRequest.findMany({
          // Your own requests go to another reviewer, never into your own queue.
          where: { schoolId, ...statusWhere, ...(session.staffId ? { staffId: { not: session.staffId } } : {}) },
          include: { staff: { include: { user: { select: { role: true } } } }, leaveType: true, attachments: true },
          orderBy,
          take,
        })
      : Promise.resolve([]),
    canReviewStudents
      ? prisma.studentLeaveRequest.findMany({
          where: { AND: [studentLeaveReviewScope(session), statusWhere] },
          include: {
            student: { include: { class: true, section: true } },
            requestedBy: { select: { guardian: { select: { firstName: true, lastName: true, relation: true } } } },
            attachments: true,
          },
          orderBy,
          take,
        })
      : Promise.resolve([]),
    canReviewStaff
      ? prisma.leaveRequest.count({
          where: { schoolId, status: "PENDING", ...(session.staffId ? { staffId: { not: session.staffId } } : {}) },
        })
      : Promise.resolve(0),
    canReviewStudents
      ? prisma.studentLeaveRequest.count({ where: { AND: [studentLeaveReviewScope(session), { status: "PENDING" }] } })
      : Promise.resolve(0),
  ]);

  const staffItems: ReceivedLeaveItem[] = staffRequests.map((r) => ({
    id: r.id,
    personName: `${r.staff.firstName} ${r.staff.lastName}`,
    photoUrl: r.staff.photoUrl,
    tag: ROLE_LABELS[r.staff.user.role],
    subline: `${r.staff.designation} · ${r.leaveType.name}`,
    startDate: isoDate(r.startDate),
    endDate: isoDate(r.endDate),
    days: r.days,
    reason: r.reason,
    status: r.status,
    reviewComment: r.reviewComment,
    reviewedAt: r.reviewedAt?.toISOString() ?? null,
    attachments: toAttachments(r.attachments),
  }));

  const studentItems: ReceivedLeaveItem[] = studentRequests.map((r) => {
    const g = r.requestedBy.guardian;
    return {
      id: r.id,
      personName: `${r.student.firstName} ${r.student.lastName}`,
      photoUrl: r.student.photoUrl,
      tag: `${r.student.class.name}-${r.student.section.name}`,
      subline: g ? `Requested by ${g.firstName} ${g.lastName} (${g.relation})` : "Requested by guardian",
      startDate: isoDate(r.startDate),
      endDate: isoDate(r.endDate),
      days: r.days,
      reason: r.reason,
      status: r.status,
      reviewComment: r.reviewComment,
      reviewedAt: r.reviewedAt?.toISOString() ?? null,
      attachments: toAttachments(r.attachments),
    };
  });

  return (
    <div className="space-y-5">
      <LinkTabs
        label="Request status"
        value={status}
        options={[
          { value: "pending", label: `Pending (${staffPendingCount + studentPendingCount})`, href: "/leave" },
          { value: "decided", label: "Decided", href: "/leave?status=decided" },
        ]}
      />

      {canReviewStaff ? (
        <Panel
          flush
          icon={Briefcase}
          title="Staff requests"
          description={pending ? `${staffItems.length} awaiting a decision` : `Last ${DECIDED_LIMIT} decided`}
        >
          <ReceivedLeaveList
            kind="staff"
            requests={staffItems}
            emptyTitle={pending ? "No pending staff leave requests" : "No decided staff requests yet"}
          />
        </Panel>
      ) : null}

      {canReviewStudents ? (
        <Panel
          flush
          icon={GraduationCap}
          title="Student requests"
          description={
            pending
              ? `${studentItems.length} awaiting a decision${session.role === "TEACHER" ? " · your class only" : ""}`
              : `Last ${DECIDED_LIMIT} decided`
          }
        >
          <ReceivedLeaveList
            kind="student"
            requests={studentItems}
            emptyTitle={pending ? "No pending student leave requests" : "No decided student requests yet"}
          />
        </Panel>
      ) : null}
    </div>
  );
}

async function MyLeaveView({
  schoolId,
  staffId,
  leaveTypes,
  applyAction,
}: {
  schoolId: string;
  staffId: string;
  leaveTypes: { id: string; name: string; defaultAnnualQuota: number }[];
  applyAction: ReactNode;
}) {
  const [school, requests] = await Promise.all([
    prisma.school.findUnique({
      where: { id: schoolId },
      select: { currentAcademicYearId: true, currentAcademicYear: { select: { name: true } } },
    }),
    prisma.leaveRequest.findMany({
      where: { schoolId, staffId },
      include: { leaveType: true, attachments: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const balances = school?.currentAcademicYearId
    ? await prisma.leaveBalance.findMany({ where: { schoolId, staffId, academicYearId: school.currentAcademicYearId } })
    : [];
  const balanceByType = new Map(balances.map((b) => [b.leaveTypeId, b]));
  const balanceCards: LeaveBalanceItem[] = leaveTypes.map((lt) => ({
    leaveTypeId: lt.id,
    leaveTypeName: lt.name,
    allocated: balanceByType.get(lt.id)?.allocated ?? lt.defaultAnnualQuota,
    used: balanceByType.get(lt.id)?.used ?? 0,
  }));

  const historyItems: LeaveRequestListItem[] = requests.map((r) => ({
    id: r.id,
    title: r.leaveType.name,
    startDate: isoDate(r.startDate),
    endDate: isoDate(r.endDate),
    days: r.days,
    reason: r.reason,
    status: r.status,
    reviewComment: r.reviewComment,
    attachments: toAttachments(r.attachments),
  }));

  const pendingCount = requests.filter((r) => r.status === "PENDING").length;

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
      <Panel icon={Wallet} title="Balance" description={school?.currentAcademicYear?.name ?? "Current academic year"}>
        {leaveTypes.length === 0 ? (
          <EmptyState
            compact
            bordered={false}
            icon={CalendarRange}
            title="No leave types yet"
            description="Ask an admin to set up leave types."
          />
        ) : (
          <LeaveBalanceCards balances={balanceCards} />
        )}
      </Panel>
      <Panel
        flush
        icon={History}
        title="Requests"
        description={
          requests.length === 0
            ? "Nothing applied for yet"
            : `${requests.length} total${pendingCount ? ` · ${pendingCount} pending` : ""}`
        }
      >
        <LeaveRequestList kind="staff" requests={historyItems} emptyAction={leaveTypes.length ? applyAction : undefined} />
      </Panel>
    </div>
  );
}

async function ParentLeaveView({ userId, schoolId }: { userId: string; schoolId: string }) {
  const guardian = await prisma.guardian.findFirst({
    where: { userId, schoolId },
    include: { students: { include: { student: true } } },
  });
  const children = guardian?.students.map((sg) => sg.student) ?? [];

  const requests = await prisma.studentLeaveRequest.findMany({
    where: { schoolId, studentId: { in: children.map((c) => c.id) } },
    include: { student: true, attachments: true },
    orderBy: { createdAt: "desc" },
  });

  const historyItems: LeaveRequestListItem[] = requests.map((r) => ({
    id: r.id,
    title: `${r.student.firstName} ${r.student.lastName}`,
    startDate: isoDate(r.startDate),
    endDate: isoDate(r.endDate),
    days: r.days,
    reason: r.reason,
    status: r.status,
    reviewComment: r.reviewComment,
    attachments: toAttachments(r.attachments),
  }));

  const applyAction = (
    <StudentLeaveRequestDialog students={children.map((c) => ({ id: c.id, name: `${c.firstName} ${c.lastName}` }))} />
  );
  const pendingCount = requests.filter((r) => r.status === "PENDING").length;

  return (
    <div>
      <PageHeader
        icon={CalendarRange}
        tone="violet"
        title="Leave"
        description="Request leave for your children and track the school's decision."
        actions={applyAction}
      />
      {children.length === 0 ? (
        <EmptyState icon={Inbox} title="No children linked" description="Contact the school office if this looks wrong." />
      ) : (
        <Panel
          flush
          icon={History}
          title="Requests"
          description={
            requests.length === 0
              ? children.map((c) => c.firstName).join(", ")
              : `${requests.length} total${pendingCount ? ` · ${pendingCount} pending` : ""}`
          }
        >
          <LeaveRequestList kind="student" requests={historyItems} emptyAction={applyAction} />
        </Panel>
      )}
    </div>
  );
}

/** Server-rendered tab strip: each option is a link, so the view lives in the URL. */
function LinkTabs<T extends string>({
  label,
  value,
  options,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; href: string }[];
}) {
  return (
    <nav aria-label={label} className="inline-grid min-h-9 max-w-full grid-flow-col auto-cols-[minmax(0,1fr)] rounded-lg border bg-muted/40 p-0.5">
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Link
            key={o.value}
            href={o.href}
            aria-current={selected ? "page" : undefined}
            className={cn(
              "flex min-w-0 items-center justify-center rounded-md px-2 py-1 text-center text-xs leading-tight font-medium transition-colors sm:px-3 duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
              selected
                ? "bg-surface-raised text-foreground shadow-card ring-1 ring-border-strong ring-inset"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {o.label}
          </Link>
        );
      })}
    </nav>
  );
}
