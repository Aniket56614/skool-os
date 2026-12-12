"use server";

import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { assertPermission } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import { studentSchema, studentStatusUpdateSchema, type StudentInput } from "@/lib/validations/student";
import { optionalEmailSchema, optionalIndianPhoneSchema } from "@/lib/validations/common";
import { personLabel, recordAudit } from "@/lib/audit";
import { parseImportDate } from "@/lib/import";
import { checkCapacity, limitReachedMessage, remainingCapacity } from "@/lib/school-limits";
import { describeMovedLogins, prepareLoginMove, sendMovedLogin, type LoginMove } from "@/lib/portal-access";
import { syncStudentLogins } from "@/lib/login-sync";
import { isForeignKeyError, removeOrphanLogins, studentDeletionBlockers } from "@/lib/record-removal";
import type { ActionResult } from "./auth";

/**
 * The class, section and house ids come from the client, so check they are
 * this school's own before saving them — otherwise a student could be put on
 * another school's roster.
 */
async function studentRefsError(schoolId: string, data: { classId: string; sectionId: string; houseId?: string }): Promise<string | null> {
  const [section, house] = await Promise.all([
    prisma.section.findFirst({ where: { id: data.sectionId, schoolId, classId: data.classId }, select: { id: true } }),
    data.houseId ? prisma.house.findFirst({ where: { id: data.houseId, schoolId }, select: { id: true } }) : true,
  ]);
  if (!section) return "Selected section does not belong to the selected class.";
  if (!house) return "House not found.";
  return null;
}

export async function createStudent(input: StudentInput): Promise<ActionResult & { studentId?: string }> {
  const session = await assertPermission("students.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = studentSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const data = parsed.data;

  const [existingAdmission, refsError] = await Promise.all([
    prisma.student.findUnique({
      where: {
        schoolId_admissionNumber: { schoolId: session.schoolId, admissionNumber: data.admissionNumber },
      },
    }),
    studentRefsError(session.schoolId, data),
  ]);
  if (existingAdmission) return { error: "This admission number is already in use." };
  if (refsError) return { error: refsError };
  const overLimit = await checkCapacity(session.schoolId, "students");
  if (overLimit) return { error: overLimit };

  const student = await prisma.$transaction(async (tx) => {
    const student = await tx.student.create({
      data: {
        schoolId: session.schoolId!,
        admissionNumber: data.admissionNumber,
        firstName: data.firstName,
        lastName: data.lastName,
        dob: data.dob,
        gender: data.gender,
        classId: data.classId,
        sectionId: data.sectionId,
        rollNumber: data.rollNumber,
        houseId: data.houseId || null,
        admissionDate: data.admissionDate,
        status: data.status,
        phone: data.phone,
        email: data.email,
        address: data.address,
        bloodGroup: data.bloodGroup,
        emergencyContactName: data.emergencyContactName,
        emergencyContactPhone: data.emergencyContactPhone,
      },
    });

    for (const guardian of data.guardians) {
      const guardianRecord = await tx.guardian.create({
        data: {
          schoolId: session.schoolId!,
          firstName: guardian.firstName,
          lastName: guardian.lastName,
          relation: guardian.relation,
          phone: guardian.phone,
          email: guardian.email || null,
          occupation: guardian.occupation,
        },
      });
      await tx.studentGuardian.create({
        data: {
          studentId: student.id,
          guardianId: guardianRecord.id,
          isPrimary: guardian.isPrimary,
        },
      });
    }

    await recordAudit(
      session,
      {
        action: "CREATE",
        entityType: "Student",
        entityId: student.id,
        entityLabel: `${personLabel(student)} (${student.admissionNumber})`,
        after: student,
        description: data.guardians.length
          ? `Guardians: ${data.guardians.map((g) => `${g.firstName} ${g.lastName} (${g.relation})`).join(", ")}`
          : null,
      },
      tx
    );

    return student;
  });

  revalidatePath("/students");
  return { success: "Student admitted.", studentId: student.id };
}

export async function updateStudent(studentId: string, input: StudentInput): Promise<ActionResult> {
  const session = await assertPermission("students.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = studentSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const data = parsed.data;

  const existing = await prisma.student.findFirst({
    where: { id: studentId, schoolId: session.schoolId },
    include: { guardians: { include: { guardian: true } } },
  });
  if (!existing) return { error: "Student not found." };

  const [admissionTaken, refsError] = await Promise.all([
    prisma.student.findFirst({
      where: { schoolId: session.schoolId, admissionNumber: data.admissionNumber, NOT: { id: studentId } },
    }),
    studentRefsError(session.schoolId, data),
  ]);
  if (admissionTaken) return { error: "This admission number is already in use." };
  if (refsError) return { error: refsError };

  // A login follows its student/guardian to a new email, with a fresh password.
  const loginIds = [existing.userId, ...existing.guardians.map((l) => l.guardian.userId)].filter((id): id is string => !!id);
  const logins = loginIds.length ? await prisma.user.findMany({ where: { id: { in: loginIds } }, select: { id: true, email: true } }) : [];
  const moves: LoginMove[] = [];
  const planMove = async (userId: string | null, name: string, email: string | undefined) => {
    const login = userId ? logins.find((u) => u.id === userId) : undefined;
    if (!login) return null;
    const move = await prepareLoginMove(login, name, email);
    if (move && "error" in move) return move.error;
    if (move) moves.push(move);
    return null;
  };
  const moveErrors = [await planMove(existing.userId, `${data.firstName} ${data.lastName}`, data.email)];
  for (const g of data.guardians) {
    const link = g.guardianId ? existing.guardians.find((l) => l.guardianId === g.guardianId) : undefined;
    if (link) moveErrors.push(await planMove(link.guardian.userId, `${g.firstName} ${g.lastName}`, g.email));
  }
  const moveError = moveErrors.find(Boolean);
  if (moveError) return { error: moveError };

  await prisma.$transaction(async (tx) => {
    for (const move of moves) {
      await tx.user.update({ where: { id: move.userId }, data: move.data });
      await recordAudit(
        session,
        { action: "UPDATE", entityType: "User", entityId: move.userId, entityLabel: move.name, description: `Login email changed from ${move.from} to ${move.to}; password reset` },
        tx
      );
    }

    const student = await tx.student.update({
      where: { id: studentId },
      data: {
        admissionNumber: data.admissionNumber,
        firstName: data.firstName,
        lastName: data.lastName,
        dob: data.dob,
        gender: data.gender,
        classId: data.classId,
        sectionId: data.sectionId,
        rollNumber: data.rollNumber,
        houseId: data.houseId || null,
        admissionDate: data.admissionDate,
        phone: data.phone,
        email: data.email,
        address: data.address,
        bloodGroup: data.bloodGroup,
        emergencyContactName: data.emergencyContactName,
        emergencyContactPhone: data.emergencyContactPhone,
      },
    });

    // Guardians kept on the form are updated in place, so a guardian shared with a
    // sibling or holding a portal login keeps both. Rows removed from the form are
    // unlinked, and the guardian record goes once no other student uses it.
    const keptIds = new Set(data.guardians.map((g) => g.guardianId).filter(Boolean));
    for (const link of existing.guardians) {
      if (keptIds.has(link.guardianId)) continue;
      await tx.studentGuardian.delete({ where: { id: link.id } });
      const stillUsed = await tx.studentGuardian.count({ where: { guardianId: link.guardianId } });
      if (stillUsed === 0) await tx.guardian.delete({ where: { id: link.guardianId } });
    }

    for (const guardian of data.guardians) {
      const fields = {
        firstName: guardian.firstName,
        lastName: guardian.lastName,
        relation: guardian.relation,
        phone: guardian.phone,
        email: guardian.email || null,
        occupation: guardian.occupation,
      };
      const link = guardian.guardianId ? existing.guardians.find((l) => l.guardianId === guardian.guardianId) : undefined;
      if (link) {
        await tx.guardian.update({ where: { id: link.guardianId }, data: fields });
        if (link.isPrimary !== guardian.isPrimary) {
          await tx.studentGuardian.update({ where: { id: link.id }, data: { isPrimary: guardian.isPrimary } });
        }
        continue;
      }
      const guardianRecord = await tx.guardian.create({ data: { schoolId: session.schoolId!, ...fields } });
      await tx.studentGuardian.create({
        data: { studentId, guardianId: guardianRecord.id, isPrimary: guardian.isPrimary },
      });
    }

    const guardianSummary = (gs: { firstName: string; lastName: string; relation: string; phone?: string | null }[]) =>
      gs.map((g) => `${g.firstName} ${g.lastName} (${g.relation}${g.phone ? `, ${g.phone}` : ""})`).join("; ");
    await recordAudit(
      session,
      {
        action: "UPDATE",
        entityType: "Student",
        entityId: studentId,
        entityLabel: `${personLabel(student)} (${student.admissionNumber})`,
        before: { ...existing, guardians: guardianSummary(existing.guardians.map((g) => g.guardian)) },
        after: { ...student, guardians: guardianSummary(data.guardians) },
      },
      tx
    );

    return student;
  });

  const sent = await Promise.all(moves.map((m) => sendMovedLogin(session.schoolId!, m)));

  revalidatePath("/students");
  revalidatePath(`/students/${studentId}`);
  if (moves.length) revalidatePath("/users");
  return { success: `Student details updated.${describeMovedLogins(moves, sent)}` };
}

export async function updateStudentStatus(
  studentId: string,
  input: { status: string; reason?: string }
): Promise<ActionResult> {
  const session = await assertPermission("students.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = studentStatusUpdateSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid status." };

  const student = await prisma.student.findFirst({ where: { id: studentId, schoolId: session.schoolId } });
  if (!student) return { error: "Student not found." };
  if (parsed.data.status === "ACTIVE" && student.status !== "ACTIVE") {
    const overLimit = await checkCapacity(session.schoolId, "students");
    if (overLimit) return { error: overLimit };
  }

  const updated = await prisma.student.update({
    where: { id: studentId },
    data: { status: parsed.data.status },
  });
  if (updated.status !== student.status) await syncStudentLogins([studentId]);
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "Student",
    entityId: studentId,
    entityLabel: `${personLabel(student)} (${student.admissionNumber})`,
    before: student,
    after: updated,
    description: parsed.data.reason || null,
  });

  revalidatePath("/students");
  revalidatePath(`/students/${studentId}`);
  return { success: "Student status updated." };
}

/**
 * Permanently deletes a student added by mistake. Refused once the student has
 * any history (see `studentDeletionBlockers`); guardians no other student
 * shares, and portal logins nobody else uses, go with them.
 */
export async function deleteStudent(studentId: string): Promise<ActionResult> {
  const session = await assertPermission("students.manage");
  if (!session.schoolId) return { error: "No school context." };

  const student = await prisma.student.findFirst({
    where: { id: studentId, schoolId: session.schoolId },
    include: { guardians: { include: { guardian: { include: { _count: { select: { students: true } } } } } } },
  });
  if (!student) return { error: "Student not found." };

  const blockers = await studentDeletionBlockers(studentId);
  if (blockers) return { error: `This student has ${blockers}, so they can't be deleted. Change their status to Left or Inactive instead.` };

  const soleGuardians = student.guardians.map((g) => g.guardian).filter((g) => g._count.students === 1);
  try {
    await prisma.$transaction([
      prisma.student.delete({ where: { id: studentId } }),
      prisma.guardian.deleteMany({ where: { id: { in: soleGuardians.map((g) => g.id) } } }),
    ]);
  } catch (err) {
    if (!isForeignKeyError(err)) throw err;
    return { error: "Other records still point to this student, so they can't be deleted. Change their status to Left or Inactive instead." };
  }
  await removeOrphanLogins([student.userId, ...soleGuardians.map((g) => g.userId)].filter((id): id is string => Boolean(id)));

  const { guardians, ...before } = student;
  await recordAudit(session, {
    action: "DELETE",
    entityType: "Student",
    entityId: studentId,
    entityLabel: `${personLabel(student)} (${student.admissionNumber})`,
    before,
    description: guardians.length > 0 ? `Guardians removed with the student: ${soleGuardians.map((g) => personLabel(g)).join(", ") || "none (shared with siblings)"}` : null,
  });

  revalidatePath("/students");
  return { success: "Student deleted." };
}

export type BulkImportRow = {
  admissionNumber: string;
  firstName?: string;
  lastName?: string;
  dob?: string;
  gender?: string;
  className?: string;
  sectionName?: string;
  rollNumber?: string;
  admissionDate?: string;
  phone?: string;
  email?: string;
  guardianName?: string;
  guardianPhone?: string;
  guardianRelation?: string;
  guardianEmail?: string;
};

export type BulkImportResult = {
  imported: number;
  /** Existing students (matched by admission number) whose details changed. */
  updated: number;
  /** Existing students the file didn't change. */
  unchanged: number;
  skipped: { row: number; reason: string }[];
  /** With `parentLogins`, the guardian emails in the file still without a login, for the caller to enable in batches. */
  parentLoginEmails: string[];
  /** Logins that moved to a new email from the file, each sent a fresh password. */
  movedLogins: { name: string; email: string; emailSent: boolean }[];
};

/**
 * Adds new students and updates existing ones, matched by admission number — so an export can
 * be edited (e.g. to fill in roll numbers) and imported back. For an existing student a blank
 * cell or missing column leaves that field as it is; only filled-in values change.
 */
export async function importStudents(rows: BulkImportRow[], options: { parentLogins?: boolean } = {}): Promise<BulkImportResult> {
  const session = await assertPermission("students.import");
  if (!session.schoolId) throw new Error("No school context.");
  const schoolId = session.schoolId;

  const [classes, sections] = await Promise.all([
    prisma.schoolClass.findMany({ where: { schoolId } }),
    prisma.section.findMany({ where: { schoolId } }),
  ]);

  const skipped: { row: number; reason: string }[] = [];
  let capacity = await remainingCapacity(schoolId, "students");
  let imported = 0;
  let updated = 0;
  let unchanged = 0;
  const seen = new Set<string>();
  const parentEmails = new Set<string>();
  const movedLogins: BulkImportResult["movedLogins"] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowNum = i + 2; // header is row 1
    const val = (v: string | undefined) => v?.trim() || undefined;
    const skip = (reason: string) => skipped.push({ row: rowNum, reason });

    const admissionNumber = val(row.admissionNumber);
    if (!admissionNumber) {
      skip("Missing admission number");
      continue;
    }
    if (seen.has(admissionNumber.toLowerCase())) {
      skip(`Admission number "${admissionNumber}" appears more than once in the file`);
      continue;
    }
    seen.add(admissionNumber.toLowerCase());

    const existing = await prisma.student.findUnique({
      where: { schoolId_admissionNumber: { schoolId, admissionNumber } },
      include: { guardians: { where: { isPrimary: true }, include: { guardian: true }, take: 1 } },
    });

    // --- Parse whatever the row provides ---------------------------------------------------
    const firstName = val(row.firstName);
    const lastName = val(row.lastName);

    let classId: string | undefined;
    let sectionId: string | undefined;
    const className = val(row.className);
    const sectionName = val(row.sectionName);
    if (className || sectionName) {
      const schoolClass = className
        ? classes.find((c) => c.name.toLowerCase() === className.toLowerCase())
        : classes.find((c) => c.id === existing?.classId);
      if (!schoolClass) {
        skip(className ? `Class "${className}" not found` : "Section given without a class");
        continue;
      }
      if (!sectionName && schoolClass.id !== existing?.classId) {
        skip(`Section is required when setting the class to ${schoolClass.name}`);
        continue;
      }
      const section = sectionName
        ? sections.find((s) => s.classId === schoolClass.id && s.name.toLowerCase() === sectionName.toLowerCase())
        : sections.find((s) => s.id === existing?.sectionId);
      if (!section) {
        skip(`Section "${sectionName}" not found in ${schoolClass.name}`);
        continue;
      }
      classId = schoolClass.id;
      sectionId = section.id;
    }

    const dob = val(row.dob) ? parseImportDate(row.dob) : undefined;
    const admissionDate = val(row.admissionDate) ? parseImportDate(row.admissionDate) : undefined;
    if (dob === null || admissionDate === null) {
      skip("Invalid date (use YYYY-MM-DD or DD-MM-YYYY)");
      continue;
    }

    const genderRaw = val(row.gender)?.toUpperCase();
    if (genderRaw && !["MALE", "FEMALE", "OTHER"].includes(genderRaw)) {
      skip(`Invalid gender "${row.gender}"`);
      continue;
    }
    const gender = genderRaw as "MALE" | "FEMALE" | "OTHER" | undefined;

    const rollNumber = val(row.rollNumber);
    if (rollNumber && rollNumber.length > 20) {
      skip("Roll number is too long (max 20 characters)");
      continue;
    }
    const phone = optionalIndianPhoneSchema.safeParse(row.phone ?? "");
    if (!phone.success) {
      skip(`Invalid phone "${row.phone}"`);
      continue;
    }
    const email = optionalEmailSchema.safeParse(row.email ?? "");
    if (!email.success) {
      skip(`Invalid email "${row.email}"`);
      continue;
    }

    const guardianPhoneParsed = optionalIndianPhoneSchema.safeParse(row.guardianPhone ?? "");
    if (!guardianPhoneParsed.success) {
      skip(`Invalid guardian phone "${row.guardianPhone}"`);
      continue;
    }

    const guardianEmailParsed = optionalEmailSchema.safeParse(row.guardianEmail ?? "");
    if (!guardianEmailParsed.success) {
      skip(`Invalid guardian email "${row.guardianEmail}"`);
      continue;
    }
    const guardianEmail = guardianEmailParsed.data || undefined;

    const guardianName = val(row.guardianName);
    const guardianPhone = guardianPhoneParsed.data || undefined;
    const guardianRelation = val(row.guardianRelation);
    const [gFirst, ...gRest] = (guardianName ?? "").split(" ");

    // --- New student -------------------------------------------------------------------------
    if (!existing) {
      const missing = [
        !firstName && "First Name",
        !lastName && "Last Name",
        !dob && "Date of Birth",
        !gender && "Gender",
        !classId && "Class",
        !sectionId && "Section",
        !admissionDate && "Admission Date",
      ].filter(Boolean);
      if (missing.length > 0) {
        skip(`New student needs: ${missing.join(", ")}`);
        continue;
      }
      if (capacity !== null && capacity <= 0) {
        skip(limitReachedMessage("students"));
        continue;
      }
      try {
        await prisma.$transaction(async (tx) => {
          const student = await tx.student.create({
            data: {
              schoolId,
              admissionNumber,
              firstName: firstName!,
              lastName: lastName!,
              dob: dob!,
              gender: gender!,
              classId: classId!,
              sectionId: sectionId!,
              rollNumber: rollNumber ?? null,
              admissionDate: admissionDate!,
              phone: phone.data || null,
              email: email.data || null,
            },
          });
          await recordAudit(
            session,
            {
              action: "CREATE",
              entityType: "Student",
              entityId: student.id,
              entityLabel: `${personLabel(student)} (${student.admissionNumber})`,
              after: student,
              description: "Imported from spreadsheet",
            },
            tx
          );
          if (guardianName && guardianPhone) {
            const guardian = await tx.guardian.create({
              data: {
                schoolId,
                firstName: gFirst || guardianName,
                lastName: gRest.join(" ") || "-",
                relation: guardianRelation || "Guardian",
                phone: guardianPhone,
                email: guardianEmail ?? null,
              },
            });
            await tx.studentGuardian.create({ data: { studentId: student.id, guardianId: guardian.id, isPrimary: true } });
          }
        });
        imported += 1;
        if (guardianEmail && guardianName && guardianPhone) parentEmails.add(guardianEmail);
        if (capacity !== null) capacity -= 1;
      } catch (err) {
        skip(err instanceof Error ? err.message : "Unknown error");
      }
      continue;
    }

    // --- Existing student: change only the filled-in fields that differ ----------------------
    const sameDay = (a: Date, b: Date) => a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10);
    const changes: Prisma.StudentUncheckedUpdateInput = {};
    if (firstName && firstName !== existing.firstName) changes.firstName = firstName;
    if (lastName && lastName !== existing.lastName) changes.lastName = lastName;
    if (dob && !sameDay(dob, existing.dob)) changes.dob = dob;
    if (gender && gender !== existing.gender) changes.gender = gender;
    if (classId && classId !== existing.classId) changes.classId = classId;
    if (sectionId && sectionId !== existing.sectionId) changes.sectionId = sectionId;
    if (rollNumber && rollNumber !== existing.rollNumber) changes.rollNumber = rollNumber;
    if (admissionDate && !sameDay(admissionDate, existing.admissionDate)) changes.admissionDate = admissionDate;
    if (phone.data && phone.data !== existing.phone) changes.phone = phone.data;
    if (email.data && email.data !== existing.email) changes.email = email.data;

    const primary = existing.guardians[0]?.guardian;
    const guardianChanges: Prisma.GuardianUpdateInput = {};
    if (primary) {
      if (guardianName && guardianName !== `${primary.firstName} ${primary.lastName}`.trim()) {
        guardianChanges.firstName = gFirst || guardianName;
        guardianChanges.lastName = gRest.join(" ") || "-";
      }
      if (guardianPhone && guardianPhone !== primary.phone) guardianChanges.phone = guardianPhone;
      if (guardianRelation && guardianRelation !== primary.relation) guardianChanges.relation = guardianRelation;
      if (guardianEmail && guardianEmail !== primary.email) guardianChanges.email = guardianEmail;
    }
    const addGuardian = !primary && !!guardianName && !!guardianPhone;
    // An existing guardian's email (just set or already on file) can still get a login.
    const loginEmail = primary ? (guardianEmail ?? primary.email) : addGuardian ? guardianEmail : undefined;

    if (Object.keys(changes).length === 0 && Object.keys(guardianChanges).length === 0 && !addGuardian) {
      unchanged += 1;
      if (loginEmail) parentEmails.add(loginEmail.toLowerCase());
      continue;
    }

    // A login follows the student/guardian to a new email, with a fresh password.
    const rowMoves: LoginMove[] = [];
    let moveError: string | null = null;
    const emailChanges: [string | null | undefined, string, string | undefined][] = [
      [changes.email ? existing.userId : null, personLabel(existing)!, changes.email as string | undefined],
      [guardianChanges.email ? primary?.userId : null, personLabel(primary) ?? "", guardianChanges.email as string | undefined],
    ];
    for (const [userId, name, newEmail] of emailChanges) {
      if (!userId) continue;
      const login = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true } });
      const move = login ? await prepareLoginMove(login, name, newEmail) : null;
      if (move && "error" in move) {
        moveError = move.error;
        break;
      }
      if (move) rowMoves.push(move);
    }
    if (moveError) {
      skip(moveError);
      continue;
    }

    try {
      await prisma.$transaction(async (tx) => {
        const label = `${personLabel(existing)} (${existing.admissionNumber})`;
        for (const move of rowMoves) {
          await tx.user.update({ where: { id: move.userId }, data: move.data });
          await recordAudit(
            session,
            { action: "UPDATE", entityType: "User", entityId: move.userId, entityLabel: move.name, description: `Login email changed from ${move.from} to ${move.to} by spreadsheet import; password reset` },
            tx
          );
        }
        if (Object.keys(changes).length > 0) {
          const student = await tx.student.update({ where: { id: existing.id }, data: changes });
          await recordAudit(
            session,
            {
              action: "UPDATE",
              entityType: "Student",
              entityId: existing.id,
              entityLabel: `${personLabel(student)} (${student.admissionNumber})`,
              before: { ...existing, guardians: undefined },
              after: student,
              description: "Updated from spreadsheet import",
            },
            tx
          );
        }
        if (primary && Object.keys(guardianChanges).length > 0) {
          const guardian = await tx.guardian.update({ where: { id: primary.id }, data: guardianChanges });
          await recordAudit(
            session,
            {
              action: "UPDATE",
              entityType: "Guardian",
              entityId: guardian.id,
              entityLabel: `${personLabel(guardian)}, guardian of ${label}`,
              before: primary,
              after: guardian,
              description: "Updated from spreadsheet import",
            },
            tx
          );
        }
        if (addGuardian) {
          const guardian = await tx.guardian.create({
            data: {
              schoolId,
              firstName: gFirst || guardianName!,
              lastName: gRest.join(" ") || "-",
              relation: guardianRelation || "Guardian",
              phone: guardianPhone!,
              email: guardianEmail ?? null,
            },
          });
          await tx.studentGuardian.create({ data: { studentId: existing.id, guardianId: guardian.id, isPrimary: true } });
          await recordAudit(
            session,
            {
              action: "CREATE",
              entityType: "Guardian",
              entityId: guardian.id,
              entityLabel: `${personLabel(guardian)}, guardian of ${label}`,
              after: guardian,
              description: "Added from spreadsheet import",
            },
            tx
          );
        }
      });
      updated += 1;
      if (loginEmail) parentEmails.add(loginEmail.toLowerCase());
      for (const move of rowMoves) movedLogins.push({ name: move.name, email: move.to, emailSent: await sendMovedLogin(schoolId, move) });
    } catch (err) {
      skip(err instanceof Error ? err.message : "Unknown error");
    }
  }

  // Only emails with a guardian still lacking a login are worth sending on.
  let parentLoginEmails: string[] = [];
  if (options.parentLogins && parentEmails.size > 0) {
    const pending = await prisma.guardian.findMany({
      where: { schoolId, userId: null, email: { in: [...parentEmails], mode: "insensitive" } },
      select: { email: true },
    });
    parentLoginEmails = [...new Set(pending.map((g) => g.email!.toLowerCase()))].sort();
  }

  revalidatePath("/students");
  return { imported, updated, unchanged, skipped, parentLoginEmails, movedLogins };
}
