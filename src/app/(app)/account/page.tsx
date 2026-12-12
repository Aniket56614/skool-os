import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { format, formatDistanceToNow } from "date-fns";
import {
  BadgeCheck,
  Briefcase,
  Building2,
  CalendarDays,
  Clock,
  GraduationCap,
  Hash,
  IdCard,
  KeyRound,
  Mail,
  Phone,
  School,
  ShieldCheck,
  UserRound,
  Users,
} from "lucide-react";
import { requireUser } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { ROLE_LABELS, STAFF_ROLES } from "@/lib/rbac";
import { userPhotoUrl } from "@/lib/profile-photo";
import { Panel } from "@/components/shared/panel";
import { PhoneText } from "@/components/shared/phone-text";
import { AccountPhoto } from "@/components/account/account-photo";
import { ChangePasswordForm } from "@/components/account/change-password-form";
import { EditProfileDialog } from "@/components/account/edit-profile-dialog";
import { DigestToggle } from "@/components/platform/digest-toggle";
import { DIGEST_ROLES } from "@/lib/daily-digest";
import { sendDigestNow, setDailyDigest } from "@/actions/account";
import { setMessagingOptOut } from "@/actions/messaging";
import { RunActionButton } from "@/components/library/run-action-button";
import { StatusBadge } from "@/components/shared/status-badge";

type Detail = { icon: LucideIcon; label: string; value: string | null | undefined; display?: ReactNode };

export default async function AccountPage() {
  const session = await requireUser();

  const [user, photoUrl] = await Promise.all([
    prisma.user.findUnique({
      where: { id: session.userId },
      select: {
        email: true,
        name: true,
        phone: true,
        createdAt: true,
        lastLoginAt: true,
        weeklyDigest: true,
        dailyDigest: true,
        messagingOptOut: true,
        school: { select: { name: true, city: true } },
        staff: {
          select: {
            firstName: true,
            lastName: true,
            employeeId: true,
            designation: true,
            phone: true,
            joiningDate: true,
            department: { select: { name: true } },
          },
        },
        student: {
          select: {
            admissionNumber: true,
            rollNumber: true,
            phone: true,
            class: { select: { name: true } },
            section: { select: { name: true } },
          },
        },
        guardian: {
          select: {
            relation: true,
            phone: true,
            students: { select: { student: { select: { firstName: true, lastName: true } } } },
          },
        },
      },
    }),
    userPhotoUrl(session.userId),
  ]);

  const name = session.name || session.email;
  const roleLabel = ROLE_LABELS[session.role];
  const schoolName = user?.school ? [user.school.name, user.school.city].filter(Boolean).join(", ") : null;
  const phone = user?.staff?.phone ?? user?.student?.phone ?? user?.guardian?.phone ?? user?.phone;
  // Staff, admins and Super Admins edit their own name (and add a phone if missing); everyone else goes through the school.
  const editableName = (() => {
    if (STAFF_ROLES.includes(session.role) && user?.staff) return user.staff;
    if (session.role !== "SUPER_ADMIN" || !user || user.staff) return null;
    const [firstName = "", ...rest] = (user.name ?? "").split(" ");
    return { firstName, lastName: rest.join(" ") };
  })();

  const details: Detail[] = [
    { icon: UserRound, label: "Full name", value: session.name },
    { icon: Mail, label: "Email", value: session.email },
    { icon: Phone, label: "Phone", value: phone, display: phone ? <PhoneText phone={phone} /> : null },
    { icon: ShieldCheck, label: "Role", value: roleLabel },
  ];
  if (user?.staff) {
    details.push(
      { icon: IdCard, label: "Employee ID", value: user.staff.employeeId },
      { icon: Briefcase, label: "Designation", value: user.staff.designation },
      { icon: Building2, label: "Department", value: user.staff.department?.name },
      { icon: CalendarDays, label: "Joined", value: format(user.staff.joiningDate, "d MMM yyyy") }
    );
  }
  if (user?.student) {
    details.push(
      { icon: IdCard, label: "Admission no.", value: user.student.admissionNumber },
      { icon: GraduationCap, label: "Class", value: `${user.student.class.name} – ${user.student.section.name}` },
      { icon: Hash, label: "Roll no.", value: user.student.rollNumber }
    );
  }
  if (user?.guardian) {
    details.push(
      { icon: Users, label: "Relation", value: user.guardian.relation },
      {
        icon: GraduationCap,
        label: user.guardian.students.length === 1 ? "Child" : "Children",
        value: user.guardian.students.map((s) => `${s.student.firstName} ${s.student.lastName}`).join(", "),
      }
    );
  }
  if (schoolName) details.push({ icon: School, label: "School", value: schoolName });

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Profile header */}
      <section className="surface overflow-hidden">
        <div
          aria-hidden
          className="relative h-28 bg-gradient-to-br from-primary/35 via-violet/25 to-cyan/20 sm:h-36"
        >
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,var(--color-foreground)_1px,transparent_0)] [background-size:18px_18px] opacity-[0.07]" />
        </div>
        <div className="flex flex-col items-center gap-4 px-6 pb-6 text-center sm:flex-row sm:items-end sm:text-left">
          <div className="-mt-14 sm:-mt-16">
            <AccountPhoto name={name} photoUrl={photoUrl} />
          </div>
          <div className="min-w-0 flex-1 sm:pb-7">
            <h1 className="text-title truncate">{name}</h1>
            <p className="truncate text-sm text-muted-foreground">{session.email}</p>
            <div className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start">
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/12 px-2.5 py-0.5 text-xs font-semibold text-primary">
                <BadgeCheck className="size-3.5" /> {roleLabel}
              </span>
              {schoolName ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                  <School className="size-3.5" /> {schoolName}
                </span>
              ) : null}
            </div>
          </div>
        </div>
        <dl className="grid grid-cols-2 divide-x border-t text-sm">
          <Stat icon={CalendarDays} label="Member since" value={user ? format(user.createdAt, "MMM yyyy") : "—"} />
          <Stat
            icon={Clock}
            label="Last sign-in"
            value={user?.lastLoginAt ? formatDistanceToNow(user.lastLoginAt, { addSuffix: true }) : "—"}
          />
        </dl>
      </section>

      {/* Two independent stacks, so a short card never leaves a hole beside a tall one. */}
      <div className="grid items-start gap-5 sm:gap-6 lg:grid-cols-5">
        <div className="space-y-5 sm:space-y-6 lg:col-span-3">
        <Panel
          title="Personal details"
          icon={UserRound}
          tone="blue"
          description={
            editableName ? "Your email can't be changed here" : "Contact your school administrator to update these"
          }
          action={
            editableName ? (
              <EditProfileDialog
                firstName={editableName.firstName}
                lastName={editableName.lastName}
                phone={phone ?? null}
                canChangePhone={session.role === "SUPER_ADMIN" && !user?.staff}
              />
            ) : null
          }
        >
          <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
            {details.map((d) => (
              <div key={d.label} className="flex min-w-0 items-start gap-3">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <d.icon className="size-4" />
                </div>
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{d.label}</dt>
                  <dd className="mt-0.5 text-sm font-medium wrap-anywhere">
                    {d.display || d.value || <span className="text-muted-foreground">—</span>}
                  </dd>
                </div>
              </div>
            ))}
          </dl>
        </Panel>

        {session.role === "SUPER_ADMIN" && !session.impersonatorId ? (
          <Panel title="Weekly platform digest" icon={Mail} tone="blue" description="What needs attention, every Monday at 9 am">
            <div className="pb-5">
              <DigestToggle on={user?.weeklyDigest ?? true} />
            </div>
          </Panel>
        ) : null}

        {(session.role === "PARENT" || session.role === "STUDENT") && session.schoolId ? (
          <Panel title="WhatsApp & SMS from school" icon={Phone} tone="blue" description="Absences, fees, meetings and other updates you choose">
            <div className="space-y-3 pb-5">
              <p className="text-sm text-pretty text-muted-foreground">
                When your school turns it on, important updates also come to your mobile number. You&apos;ll always see them here in the app.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={user?.messagingOptOut ? "INACTIVE" : "ACTIVE"} label={user?.messagingOptOut ? "Stopped" : "On"} />
                <RunActionButton label={user?.messagingOptOut ? "Start messages again" : "Stop WhatsApp & SMS"} action={setMessagingOptOut.bind(null, !user?.messagingOptOut)} />
              </div>
            </div>
          </Panel>
        ) : null}

        {(DIGEST_ROLES as readonly string[]).includes(session.role) && session.schoolId ? (
          <Panel title="Daily summary email" icon={Mail} tone="blue" description="Today at a glance, every school day at 5:30 pm">
            <div className="space-y-3 pb-5">
              <p className="text-sm text-pretty text-muted-foreground">
                Attendance, staff away and cover, fees collected, open alerts, approvals waiting for you and what&apos;s on tomorrow, sent to {user?.email}.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={user?.dailyDigest ? "ACTIVE" : "INACTIVE"} label={user?.dailyDigest ? "On" : "Off"} />
                <RunActionButton label={user?.dailyDigest ? "Turn off" : "Turn on"} action={setDailyDigest.bind(null, !user?.dailyDigest)} />
                <RunActionButton label="Send me today's now" pendingLabel="Sending…" action={sendDigestNow} />
              </div>
            </div>
          </Panel>
        ) : null}
        </div>

        <Panel className="lg:col-span-2" title="Password" icon={KeyRound} tone="amber" description="Pick one you don't use anywhere else">
          <ChangePasswordForm />
        </Panel>
      </div>
    </div>
  );
}

function Stat({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 px-6 py-4">
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="truncate font-medium">{value}</dd>
      </div>
    </div>
  );
}
