import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { SchoolProfileForm } from "@/components/school-setup/school-profile-form";
import { AcademicYearsPanel } from "@/components/school-setup/academic-years-panel";
import { ClassesSectionsPanel } from "@/components/school-setup/classes-sections-panel";
import { SubjectsPanel } from "@/components/school-setup/subjects-panel";
import { DepartmentsPanel } from "@/components/school-setup/departments-panel";
import { HousesPanel } from "@/components/school-setup/houses-panel";
import { HolidaysPanel } from "@/components/school-setup/holidays-panel";
import { SetupShell } from "@/components/school-setup/setup-shell";
import { SETUP_SECTIONS, type SectionStatus, type SetupSection, type SetupStep } from "@/components/school-setup/setup-sections";
import { Building2 } from "lucide-react";

export default async function SchoolSetupPage({ searchParams }: PageProps<"/school-setup">) {
  const session = await requirePermission("school.viewSetup");
  const sp = await searchParams;
  const requestedTab = typeof sp.tab === "string" ? sp.tab : "";
  const initialTab: SetupSection = (SETUP_SECTIONS as readonly string[]).includes(requestedTab)
    ? (requestedTab as SetupSection)
    : "profile";
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;
  const canManage = roleCan(session, "school.manage");

  const [school, academicYears, classes, sections, subjects, departments, houses, holidays, staff] =
    await Promise.all([
      prisma.school.findUniqueOrThrow({ where: { id: schoolId } }),
      prisma.academicYear.findMany({ where: { schoolId }, orderBy: { startDate: "desc" } }),
      prisma.schoolClass.findMany({
        where: { schoolId },
        orderBy: [{ order: "asc" }, { name: "asc" }],
        include: { _count: { select: { students: true } } },
      }),
      prisma.section.findMany({
        where: { schoolId },
        orderBy: { name: "asc" },
        include: { _count: { select: { students: true } } },
      }),
      prisma.subject.findMany({
        where: { schoolId },
        orderBy: { name: "asc" },
        include: { _count: { select: { staff: true } } },
      }),
      prisma.department.findMany({
        where: { schoolId },
        orderBy: { name: "asc" },
        include: { _count: { select: { staff: true, subjects: true } } },
      }),
      prisma.house.findMany({ where: { schoolId }, orderBy: { name: "asc" }, include: { _count: { select: { students: true } } } }),
      prisma.holiday.findMany({ where: { schoolId }, orderBy: { date: "asc" } }),
      prisma.staff.findMany({ where: { schoolId, employmentStatus: "ACTIVE" }, orderBy: { firstName: "asc" } }),
    ]);

  // "Today" in the school's own timezone, as yyyy-mm-dd — computed once here
  // so server and client render the same countdowns.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: school.timezone }).format(new Date());

  const classesWithSections = classes.map((c) => ({
    id: c.id,
    name: c.name,
    studentCount: c._count.students,
    sections: sections
      .filter((s) => s.classId === c.id)
      .map((s) => ({ id: s.id, name: s.name, classTeacherId: s.classTeacherId, studentCount: s._count.students })),
  }));

  // --- Where setup stands --------------------------------------------------
  const currentYear = academicYears.find((y) => y.isActive);
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const hasContact = !!(school.address || school.city) && !!(school.phone || school.email);
  const classesWithoutSections = classesWithSections.filter((c) => c.sections.length === 0).length;
  const sectionsWithoutTeacher = sections.filter((s) => !s.classTeacherId).length;
  const upcomingHolidays = holidays.filter((h) => day(h.date) >= today).length;
  const sessionHolidays = currentYear
    ? holidays.filter((h) => h.date >= currentYear.startDate && h.date <= currentYear.endDate).length
    : upcomingHolidays;

  const steps: SetupStep[] = [
    { label: "Add contact details", hint: "Address plus a phone or email", done: hasContact, section: "profile" },
    {
      label: "Set the current session",
      hint: currentYear ? currentYear.name : "Add an academic year and make it current",
      done: !!currentYear,
      section: "years",
    },
    {
      label: "Add classes and sections",
      hint: classesWithoutSections ? `${classesWithoutSections} class(es) still need a section` : "e.g. Class 1 – A, B",
      done: classes.length > 0 && classesWithoutSections === 0,
      section: "classes",
    },
    {
      label: "Assign class teachers",
      hint: sectionsWithoutTeacher ? `${sectionsWithoutTeacher} section(s) without one` : "One per section",
      done: sections.length > 0 && sectionsWithoutTeacher === 0,
      section: "classes",
    },
    { label: "Add subjects", hint: "With short codes, e.g. MATH", done: subjects.length > 0, section: "subjects" },
    { label: "Mark this session's holidays", hint: "Festivals and breaks", done: sessionHolidays > 0, section: "holidays" },
  ];

  const attention = (when: boolean, why: string) => (canManage && when ? why : undefined);
  const count = (n: number) => (n ? String(n) : undefined);
  const status: Partial<Record<SetupSection, SectionStatus>> = {
    profile: {
      attention: attention(!hasContact, "Contact details missing") ?? attention(!school.logoUrl, "No logo — report cards print without one"),
    },
    years: { meta: currentYear?.name, attention: attention(!currentYear, "No current session") },
    holidays: { meta: count(upcomingHolidays), attention: attention(sessionHolidays === 0, "No holidays this session") },
    classes: {
      meta: count(classes.length),
      attention: attention(classes.length === 0 || classesWithoutSections > 0 || sectionsWithoutTeacher > 0, "Sections or class teachers missing"),
    },
    subjects: { meta: count(subjects.length), attention: attention(subjects.length === 0, "No subjects yet") },
    departments: { meta: count(departments.length) },
    houses: { meta: count(houses.length) },
  };

  return (
    <div>
      <PageHeader
        icon={Building2}
        title="School Setup"
        description={canManage ? "Your school's profile, calendar and academic structure." : "Your school's profile, calendar and academic structure (view only)."}
      />

      <SetupShell
        key={initialTab}
        initial={initialTab}
        status={status}
        steps={canManage ? steps : undefined}
        panels={{
          profile: (
            <SchoolProfileForm
              canManage={canManage}
              logoUrl={school.logoUrl}
              school={{
                name: school.name,
                address: school.address ?? "",
                city: school.city ?? "",
                state: school.state ?? "",
                pincode: school.pincode ?? "",
                phone: school.phone ?? "",
                email: school.email ?? "",
                website: school.website ?? "",
                workingDays: school.workingDays,
                teachersCanEditAttendance: school.teachersCanEditAttendance,
              }}
            />
          ),
          years: <AcademicYearsPanel years={academicYears} canManage={canManage} today={today} />,
          holidays: (
            <HolidaysPanel holidays={holidays.map((h) => ({ id: h.id, name: h.name, date: h.date }))} canManage={canManage} today={today} />
          ),
          classes: (
            <ClassesSectionsPanel
              classes={classesWithSections}
              canManage={canManage}
              staff={staff.map((s) => ({ id: s.id, name: `${s.firstName} ${s.lastName}` }))}
            />
          ),
          subjects: (
            <SubjectsPanel
              canManage={canManage}
              subjects={subjects.map((s) => ({ id: s.id, name: s.name, code: s.code, departmentId: s.departmentId, teacherCount: s._count.staff }))}
              departments={departments.map((d) => ({ id: d.id, name: d.name }))}
            />
          ),
          departments: (
            <DepartmentsPanel
              canManage={canManage}
              departments={departments.map((d) => ({ id: d.id, name: d.name, staffCount: d._count.staff, subjectCount: d._count.subjects }))}
            />
          ),
          houses: (
            <HousesPanel canManage={canManage} houses={houses.map((h) => ({ id: h.id, name: h.name, color: h.color, studentCount: h._count.students }))} />
          ),
        }}
      />
    </div>
  );
}
