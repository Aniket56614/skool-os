import "server-only";

import { prisma } from "@/lib/db";
import type { UserRole } from "@prisma/client";
import { hashPassword, generateTempPassword } from "@/lib/auth/password";

const DEMO_SCHOOL_SLUG = "demo-school";
const DEMO_ADMIN_EMAIL = "demo.admin@platform.local";
const DEMO_TEACHER_EMAIL = "demo.teacher@platform.local";
const DEMO_STUDENT_EMAIL = "demo.student@platform.local";
const DEMO_PARENT_EMAIL = "demo.parent@platform.local";

/**
 * The remaining staff roles, each given its own demo login so "View As" can
 * open every role's dashboard. School Admin and Teacher are set up separately
 * below because they carry extra wiring (class teacher, etc.).
 */
const EXTRA_STAFF_ROLES = [
  { role: "PRINCIPAL", email: "demo.principal@platform.local", employeeId: "DEMO-PRN", lastName: "Principal", designation: "Principal" },
  { role: "VICE_PRINCIPAL", email: "demo.viceprincipal@platform.local", employeeId: "DEMO-VPR", lastName: "Vice Principal", designation: "Vice Principal" },
  { role: "ACADEMIC_COORDINATOR", email: "demo.coordinator@platform.local", employeeId: "DEMO-ACD", lastName: "Coordinator", designation: "Academic Coordinator" },
  { role: "HR_ADMIN", email: "demo.hr@platform.local", employeeId: "DEMO-HR", lastName: "HR", designation: "HR / Admin Staff" },
  { role: "ACCOUNTANT", email: "demo.accountant@platform.local", employeeId: "DEMO-ACC", lastName: "Accountant", designation: "Accountant" },
  { role: "TRANSPORT_MANAGER", email: "demo.transport@platform.local", employeeId: "DEMO-TRM", lastName: "Transport Manager", designation: "Transport Manager" },
  { role: "DRIVER", email: "demo.driver@platform.local", employeeId: "DEMO-DRV", lastName: "Driver", designation: "Driver" },
  { role: "LIBRARIAN", email: "demo.librarian@platform.local", employeeId: "DEMO-LIB", lastName: "Librarian", designation: "Librarian" },
  { role: "LAB_ASSISTANT", email: "demo.lab@platform.local", employeeId: "DEMO-LAB", lastName: "Lab Assistant", designation: "Lab Assistant" },
] as const satisfies readonly { role: UserRole; email: string; employeeId: string; lastName: string; designation: string }[];

type ExtraStaffRole = (typeof EXTRA_STAFF_ROLES)[number]["role"];

/** Every role "View As" can switch into. */
export type DemoRole = "SCHOOL_ADMIN" | "TEACHER" | "STUDENT" | "PARENT" | ExtraStaffRole;

export const DEMO_ROLES: DemoRole[] = ["SCHOOL_ADMIN", "TEACHER", "STUDENT", "PARENT", ...EXTRA_STAFF_ROLES.map((r) => r.role)];

export type DemoAccount = {
  userId: string;
  staffId: string | null;
  name: string;
  email: string;
};

export type DemoAccounts = {
  schoolId: string;
  schoolAdmin: DemoAccount;
  teacher: DemoAccount;
  student: DemoAccount;
  parent: DemoAccount;
  /** Every demo login keyed by role, including the ones above. */
  byRole: Record<DemoRole, DemoAccount>;
};

/**
 * Ensures a fixed "Demo School" with one demo login per school role (School
 * Admin, Teacher, Student, Parent and every other staff role) exists, creating whatever is missing. Used by the demo data
 * seed (`npm run db:seed:demo`) and by the Super Admin "View As" switcher
 * (behind the `viewAs` feature flag). Safe to call repeatedly — every step checks
 * for an existing record first.
 */
export async function ensureDemoAccounts(): Promise<DemoAccounts> {
  let school = await prisma.school.findUnique({ where: { slug: DEMO_SCHOOL_SLUG } });
  if (!school) {
    school = await prisma.school.create({
      data: { name: "Demo School", slug: DEMO_SCHOOL_SLUG, city: "Demo City", state: "Demo State" },
    });
  }
  const schoolId = school.id;

  if (!school.currentAcademicYearId) {
    const now = new Date();
    const academicYear = await prisma.academicYear.create({
      data: {
        schoolId,
        name: `${now.getFullYear()}-${now.getFullYear() + 1}`,
        startDate: new Date(Date.UTC(now.getFullYear(), 3, 1)),
        endDate: new Date(Date.UTC(now.getFullYear() + 1, 2, 31)),
        isActive: true,
      },
    });
    school = await prisma.school.update({ where: { id: schoolId }, data: { currentAcademicYearId: academicYear.id } });
  }

  let schoolClass = await prisma.schoolClass.findFirst({ where: { schoolId } });
  if (!schoolClass) {
    schoolClass = await prisma.schoolClass.create({ data: { schoolId, name: "Class 1", order: 0 } });
  }

  let section = await prisma.section.findFirst({ where: { schoolId, classId: schoolClass.id } });
  if (!section) {
    section = await prisma.section.create({ data: { schoolId, classId: schoolClass.id, name: "A" } });
  }

  const passwordHash = await hashPassword(generateTempPassword());

  let adminUser = await prisma.user.findUnique({ where: { email: DEMO_ADMIN_EMAIL } });
  if (!adminUser) {
    adminUser = await prisma.user.create({
      data: { schoolId, email: DEMO_ADMIN_EMAIL, passwordHash, role: "SCHOOL_ADMIN" },
    });
    await prisma.staff.create({
      data: {
        schoolId,
        userId: adminUser.id,
        employeeId: "DEMO-ADM",
        firstName: "Demo",
        lastName: "Admin",
        designation: "School Admin",
        joiningDate: new Date(),
      },
    });
  }

  let teacherUser = await prisma.user.findUnique({ where: { email: DEMO_TEACHER_EMAIL } });
  if (!teacherUser) {
    teacherUser = await prisma.user.create({
      data: { schoolId, email: DEMO_TEACHER_EMAIL, passwordHash, role: "TEACHER" },
    });
    const teacherStaff = await prisma.staff.create({
      data: {
        schoolId,
        userId: teacherUser.id,
        employeeId: "DEMO-TCH",
        firstName: "Demo",
        lastName: "Teacher",
        designation: "Teacher",
        joiningDate: new Date(),
      },
    });
    if (!section.classTeacherId) {
      await prisma.section.update({ where: { id: section.id }, data: { classTeacherId: teacherStaff.id } });
    }
  }

  let studentUser = await prisma.user.findUnique({ where: { email: DEMO_STUDENT_EMAIL } });
  if (!studentUser) {
    studentUser = await prisma.user.create({
      data: { schoolId, email: DEMO_STUDENT_EMAIL, passwordHash, role: "STUDENT" },
    });
  }
  let student = await prisma.student.findFirst({ where: { schoolId, userId: studentUser.id } });
  if (!student) {
    student = await prisma.student.create({
      data: {
        schoolId,
        userId: studentUser.id,
        admissionNumber: "DEMO-STU",
        firstName: "Demo",
        lastName: "Student",
        dob: new Date("2015-01-01"),
        gender: "OTHER",
        classId: schoolClass.id,
        sectionId: section.id,
        admissionDate: new Date(),
        status: "ACTIVE",
      },
    });
  }

  let parentUser = await prisma.user.findUnique({ where: { email: DEMO_PARENT_EMAIL } });
  if (!parentUser) {
    parentUser = await prisma.user.create({
      data: { schoolId, email: DEMO_PARENT_EMAIL, passwordHash, role: "PARENT" },
    });
  }
  let guardian = await prisma.guardian.findFirst({ where: { schoolId, userId: parentUser.id } });
  if (!guardian) {
    guardian = await prisma.guardian.create({
      data: { schoolId, userId: parentUser.id, firstName: "Demo", lastName: "Parent", relation: "Parent", phone: "0000000000" },
    });
  }
  const existingLink = await prisma.studentGuardian.findFirst({ where: { studentId: student.id, guardianId: guardian.id } });
  if (!existingLink) {
    await prisma.studentGuardian.create({ data: { studentId: student.id, guardianId: guardian.id, isPrimary: true } });
  }

  const leaveTypeCount = await prisma.leaveType.count({ where: { schoolId } });
  if (leaveTypeCount === 0) {
    await prisma.leaveType.createMany({
      data: [
        { schoolId, name: "Casual Leave", defaultAnnualQuota: 12 },
        { schoolId, name: "Sick Leave", defaultAnnualQuota: 10 },
        { schoolId, name: "Earned Leave", defaultAnnualQuota: 15 },
        // Unpaid: approved days are deducted from salary in Payroll.
        { schoolId, name: "Leave Without Pay", defaultAnnualQuota: 0, isPaid: false },
      ],
    });
  }

  const periodCount = await prisma.timetablePeriod.count({ where: { schoolId } });
  if (periodCount === 0) {
    await prisma.timetablePeriod.createMany({
      data: [
        { schoolId, name: "Period 1", order: 1, startTime: "08:00", endTime: "08:45" },
        { schoolId, name: "Period 2", order: 2, startTime: "08:45", endTime: "09:30" },
        { schoolId, name: "Short Break", order: 3, startTime: "09:30", endTime: "09:45", isBreak: true },
        { schoolId, name: "Period 3", order: 4, startTime: "09:45", endTime: "10:30" },
        { schoolId, name: "Period 4", order: 5, startTime: "10:30", endTime: "11:15" },
      ],
    });
  }

  const extraStaff = {} as Record<ExtraStaffRole, DemoAccount>;
  for (const def of EXTRA_STAFF_ROLES) {
    let user = await prisma.user.findUnique({ where: { email: def.email }, include: { staff: true } });
    if (!user) {
      user = await prisma.user.create({
        data: {
          schoolId,
          email: def.email,
          passwordHash,
          role: def.role,
          staff: {
            create: {
              schoolId,
              employeeId: def.employeeId,
              firstName: "Demo",
              lastName: def.lastName,
              designation: def.designation,
              joiningDate: new Date(),
            },
          },
        },
        include: { staff: true },
      });
    }
    extraStaff[def.role] = { userId: user.id, staffId: user.staff?.id ?? null, name: `Demo ${def.lastName}`, email: user.email };
  }

  // The driver's dashboard shows "My Route" only once a Driver record is linked to their staff profile.
  const driverStaffId = extraStaff.DRIVER.staffId;
  if (driverStaffId && !(await prisma.driver.findUnique({ where: { staffId: driverStaffId } }))) {
    await prisma.driver.create({
      data: { schoolId, staffId: driverStaffId, name: "Demo Driver", phone: "0000000000", licenseNumber: "DEMO-DRV-LICENSE" },
    });
  }

  // A lab assistant can only manage labs they are in charge of, so give them one.
  const labStaffId = extraStaff.LAB_ASSISTANT.staffId;
  if (labStaffId && (await prisma.lab.count({ where: { schoolId, inChargeId: labStaffId } })) === 0) {
    await prisma.lab.upsert({
      where: { schoolId_name: { schoolId, name: "Demo Science Lab" } },
      update: { inChargeId: labStaffId },
      create: { schoolId, name: "Demo Science Lab", type: "PHYSICS", inChargeId: labStaffId },
    });
  }

  const [adminStaff, teacherStaff] = await Promise.all([
    prisma.staff.findUnique({ where: { userId: adminUser.id } }),
    prisma.staff.findUnique({ where: { userId: teacherUser.id } }),
  ]);

  const core = {
    schoolAdmin: {
      userId: adminUser.id,
      staffId: adminStaff?.id ?? null,
      name: "Demo Admin",
      email: adminUser.email,
    },
    teacher: {
      userId: teacherUser.id,
      staffId: teacherStaff?.id ?? null,
      name: "Demo Teacher",
      email: teacherUser.email,
    },
    student: {
      userId: studentUser.id,
      staffId: null,
      name: "Demo Student",
      email: studentUser.email,
    },
    parent: {
      userId: parentUser.id,
      staffId: null,
      name: "Demo Parent",
      email: parentUser.email,
    },
  };

  return {
    schoolId,
    ...core,
    byRole: {
      ...extraStaff,
      SCHOOL_ADMIN: core.schoolAdmin,
      TEACHER: core.teacher,
      STUDENT: core.student,
      PARENT: core.parent,
    },
  };
}
