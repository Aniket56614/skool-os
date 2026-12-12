import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan, ROLE_LABELS } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { StaffForm } from "@/components/staff/staff-form";
import { StaffStatusControl } from "@/components/staff/staff-status-control";
import { ConfirmActionButton } from "@/components/transport/confirm-action-button";
import { deleteStaff } from "@/actions/staff";
import { ResetPasswordButton } from "@/components/staff/reset-password-button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { ProfilePhotoUploader } from "@/components/shared/profile-photo-uploader";
import { Badge } from "@/components/ui/badge";
import { Panel } from "@/components/shared/panel";
import { StatusBadge, humanizeStatus } from "@/components/shared/status-badge";
import {
  DetailList,
  ProfileBackLink,
  ProfileControl,
  ProfileIdCard,
  ProfileLayout,
  ProfileMetric,
  formatProfileDate,
} from "@/components/shared/profile";
import { differenceInYears } from "date-fns";
import { BookOpen, BookUser, CalendarClock, Mail, Phone, School } from "lucide-react";
import { PhoneText } from "@/components/shared/phone-text";

export default async function StaffProfilePage({ params }: PageProps<"/staff/[id]">) {
  const session = await requirePermission("staff.view");
  if (!session.schoolId) return null;
  const { id } = await params;

  const staff = await prisma.staff.findFirst({
    where: { id, schoolId: session.schoolId },
    include: {
      department: true,
      user: true,
      subjects: { include: { subject: true } },
      classTeacherOf: { include: { class: true } },
    },
  });
  if (!staff) notFound();

  const canManage = roleCan(session, "staff.manage");

  const [departments, subjects] = await Promise.all([
    prisma.department.findMany({ where: { schoolId: session.schoolId }, orderBy: { name: "asc" } }),
    prisma.subject.findMany({ where: { schoolId: session.schoolId }, orderBy: { name: "asc" } }),
  ]);

  const name = `${staff.firstName} ${staff.lastName}`;
  // Portrait ID-card photo; an opaque tint so the dotted band never shows through initials.
  const avatarClass = "h-30 w-24 rounded-2xl text-2xl ring-4 ring-card bg-[color-mix(in_oklch,var(--tone)_16%,var(--card))]";
  const yearsOfService = differenceInYears(new Date(), staff.joiningDate);
  const sections = staff.classTeacherOf.map((s) => `${s.class.name}-${s.name}`);

  return (
    <div>
      <ProfileBackLink href="/staff" label="All staff" />

      <ProfileLayout
        card={
          <ProfileIdCard
            photo={
              canManage ? (
                <ProfilePhotoUploader stacked name={name} photoUrl={staff.photoUrl} target={{ kind: "staff", id: staff.id }} avatarClassName={avatarClass} />
              ) : (
                <PersonAvatar name={name} photoUrl={staff.photoUrl} size="lg" className={avatarClass} />
              )
            }
            name={name}
            subtitle={staff.designation}
            chips={
              <>
                <StatusBadge status={staff.employmentStatus} />
                <Badge variant="secondary">{ROLE_LABELS[staff.user.role]}</Badge>
              </>
            }
            facts={[
              { label: "Employee ID", value: staff.employeeId },
              { label: "Department", value: staff.department?.name },
              { label: "Joined", value: formatProfileDate(staff.joiningDate) },
              { label: "Gender", value: staff.gender ? humanizeStatus(staff.gender) : null },
            ]}
            footer={
              canManage ? (
                <>
                  <ProfileControl label="Status">
                    <StaffStatusControl staffId={staff.id} currentStatus={staff.employmentStatus} />
                  </ProfileControl>
                  <ProfileControl label="Sign-in">
                    <ResetPasswordButton staffId={staff.id} email={staff.user.email} />
                  </ProfileControl>
                  <ProfileControl label="Delete">
                    <ConfirmActionButton
                      label={`Delete ${staff.firstName} ${staff.lastName}`}
                      confirmMessage={`Permanently delete ${staff.firstName} ${staff.lastName} and their login? Only possible for a record added by mistake, with no attendance, timetable, payslips or other history.`}
                      action={deleteStaff.bind(null, staff.id)}
                      redirectTo="/staff"
                    />
                  </ProfileControl>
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
            <div className="grid gap-4 sm:grid-cols-3">
              <ProfileMetric
                index={0}
                icon={CalendarClock}
                label="Service"
                value={yearsOfService > 0 ? `${yearsOfService} yr${yearsOfService === 1 ? "" : "s"}` : "New"}
                detail={`Since ${formatProfileDate(staff.joiningDate)}`}
              />
              <ProfileMetric
                index={1}
                icon={BookOpen}
                label="Subjects"
                value={staff.subjects.length}
                detail={staff.subjects.length > 0 ? staff.subjects.map((s) => s.subject.name).join(", ") : "None assigned"}
              />
              <ProfileMetric
                index={2}
                icon={School}
                label="Class teacher"
                value={sections.length > 0 ? sections.length : "—"}
                detail={sections.length > 0 ? sections.join(", ") : "Not a class teacher"}
              />
            </div>

            <Panel icon={BookUser} title="Contact and records">
              <DetailList
                items={[
                  {
                    label: "Email",
                    value: (
                      <a href={`mailto:${staff.user.email}`} className="inline-flex max-w-full items-center gap-1.5 transition-colors hover:text-primary">
                        <Mail className="size-3.5 shrink-0 text-subtle-foreground" />
                        <span className="truncate">{staff.user.email}</span>
                      </a>
                    ),
                  },
                  {
                    label: "Phone",
                    value: staff.phone ? (
                      <a href={`tel:${staff.phone}`} className="inline-flex items-center gap-1.5 transition-colors hover:text-primary">
                        <Phone className="size-3.5 text-subtle-foreground" />
                        <PhoneText phone={staff.phone} />
                      </a>
                    ) : null,
                  },
                  { label: "Address", value: staff.address, wide: true },
                  { label: "Designation", value: staff.designation },
                  { label: "Date of birth", value: staff.dob ? formatProfileDate(staff.dob) : null },
                ]}
              />
            </Panel>

            <Panel icon={BookOpen} title="Subjects taught">
              {staff.subjects.length === 0 ? (
                <p className="text-sm text-muted-foreground">No subjects assigned yet.</p>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {staff.subjects.map((s) => (
                    <li key={s.id} className="rounded-lg border bg-surface px-3 py-1.5 text-[0.8125rem] font-medium">
                      {s.subject.name}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            {sections.length > 0 ? (
              <Panel icon={School} title="Class teacher of">
                <ul className="flex flex-wrap gap-2">
                  {sections.map((label) => (
                    <li key={label} className="rounded-lg border border-primary/25 bg-primary/8 px-3 py-1.5 text-[0.8125rem] font-medium text-primary">
                      {label}
                    </li>
                  ))}
                </ul>
              </Panel>
            ) : null}
          </TabsContent>

          {canManage ? (
            <TabsContent value="edit" className="mt-3">
              <StaffForm
                departments={departments.map((d) => ({ id: d.id, name: d.name }))}
                subjects={subjects.map((s) => ({ id: s.id, name: s.name }))}
                staff={{
                  id: staff.id,
                  email: staff.user.email,
                  employeeId: staff.employeeId,
                  firstName: staff.firstName,
                  lastName: staff.lastName,
                  gender: staff.gender ?? undefined,
                  dob: staff.dob ?? undefined,
                  role: staff.user.role as never,
                  designation: staff.designation,
                  departmentId: staff.departmentId ?? undefined,
                  phone: staff.phone ?? "",
                  joiningDate: staff.joiningDate,
                  address: staff.address ?? undefined,
                  subjectIds: staff.subjects.map((s) => s.subjectId),
                  employmentStatus: staff.employmentStatus,
                }}
              />
            </TabsContent>
          ) : null}
        </Tabs>
      </ProfileLayout>
    </div>
  );
}
