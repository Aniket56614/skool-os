import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/guard", async () => (await import("../../test/action-mocks")).mockGuard());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { addEnquiryNote, admitEnquiry, createEnquiry, deleteEnquiry, setEnquiryStage } from "./admissions";

const prisma = () => actionEnv.db.prisma;

const enquiry = {
  id: "enq-1",
  schoolId: "school-1",
  enquiryNumber: "ENQ-2026-0004",
  studentFirstName: "Aarav",
  studentLastName: "Gupta",
  guardianName: "Ramesh Kumar Gupta",
  guardianRelation: "Father",
  guardianPhone: "9876543210",
  guardianEmail: null,
  address: "12 MG Road",
  stage: "VISITED",
  followUpOn: new Date("2026-10-10T00:00:00Z"),
  studentId: null,
  lostReason: null,
};

const validEnquiry = { studentFirstName: "Aarav", studentLastName: "Gupta", guardianName: "Ramesh Gupta", guardianPhone: "9876543210", source: "PHONE" };
const validAdmit = { admissionNumber: "ADM-2001", sectionId: "sec-1", admissionDate: "2026-10-13", dob: "2019-05-01", gender: "MALE" };

beforeEach(() => {
  actionEnv.db.reset();
  actionEnv.session = sessionFor("SCHOOL_ADMIN");
  prisma().admissionEnquiry.findFirst.mockResolvedValue({ ...enquiry });
  prisma().admissionEnquiry.update.mockImplementation(async ({ data }: { data: object }) => ({ ...enquiry, ...data }));
});

describe("createEnquiry", () => {
  it("numbers the enquiry after the ones already taken this year", async () => {
    prisma().admissionEnquiry.count.mockResolvedValue(4);
    prisma().admissionEnquiry.create.mockImplementation(async ({ data }: { data: object }) => ({ id: "enq-9", ...data }));
    const result = await createEnquiry(validEnquiry);
    const year = new Date().getFullYear();
    expect(result).toEqual({ success: `Enquiry ENQ-${year}-0005 saved.` });
    expect(prisma().admissionEnquiry.create.mock.calls[0][0].data).toMatchObject({ enquiryNumber: `ENQ-${year}-0005`, schoolId: "school-1", source: "PHONE", classId: null });
  });

  it("rejects a bad phone number", async () => {
    expect(await createEnquiry({ ...validEnquiry, guardianPhone: "12345" })).toEqual({ error: "Enter a valid 10-digit Indian mobile number" });
  });

  it.each(["TEACHER", "ACCOUNTANT", "PARENT"] as const)("is closed to %s", async (role) => {
    actionEnv.session = sessionFor(role);
    await expect(createEnquiry(validEnquiry)).rejects.toThrow("permission");
  });
});

describe("setEnquiryStage", () => {
  it("logs the move in the follow-up timeline", async () => {
    expect(await setEnquiryStage("enq-1", { stage: "APPLIED" })).toEqual({ success: "Moved to Applied." });
    expect(prisma().admissionActivity.create.mock.calls[0][0].data).toMatchObject({ kind: "STAGE", body: "Moved from Visited school to Applied" });
  });

  it("needs a reason to mark as lost, and clears the follow-up", async () => {
    expect(await setEnquiryStage("enq-1", { stage: "LOST" })).toEqual({ error: "Say why the family didn't join" });
    await setEnquiryStage("enq-1", { stage: "LOST", lostReason: "Chose a school closer to home" });
    expect(prisma().admissionEnquiry.update.mock.calls[0][0].data).toEqual({ stage: "LOST", lostReason: "Chose a school closer to home", followUpOn: null });
  });

  it("can't move an admitted family by hand", async () => {
    prisma().admissionEnquiry.findFirst.mockResolvedValue({ ...enquiry, stage: "ADMITTED" });
    expect(await setEnquiryStage("enq-1", { stage: "NEW" })).toEqual({ error: "This family has already been admitted." });
  });
});

describe("addEnquiryNote", () => {
  it("records the note and moves the next follow-up", async () => {
    prisma().admissionActivity.create.mockResolvedValue({ id: "note-1" });
    expect(await addEnquiryNote("enq-1", { body: "Will visit Saturday", followUpOn: "2026-10-17" })).toEqual({ success: "Follow-up noted." });
    expect(prisma().admissionActivity.create.mock.calls[0][0].data).toMatchObject({ kind: "NOTE", body: "Will visit Saturday", authorName: "Test User" });
    expect(prisma().admissionEnquiry.update.mock.calls[0][0].data).toEqual({ followUpOn: new Date("2026-10-17T00:00:00Z") });
  });
});

describe("admitEnquiry", () => {
  beforeEach(() => {
    prisma().section.findFirst.mockResolvedValue({ id: "sec-1", classId: "class-5" });
    prisma().student.findUnique.mockResolvedValue(null);
    prisma().student.create.mockImplementation(async ({ data }: { data: object }) => ({ id: "stu-1", ...data }));
    prisma().guardian.create.mockResolvedValue({ id: "g-1" });
  });

  it("creates the student with the enquiring parent as primary guardian", async () => {
    const result = await admitEnquiry("enq-1", validAdmit);
    expect(result).toEqual({ success: "Aarav Gupta admitted.", studentId: "stu-1" });
    expect(prisma().student.create.mock.calls[0][0].data).toMatchObject({
      admissionNumber: "ADM-2001",
      firstName: "Aarav",
      lastName: "Gupta",
      classId: "class-5",
      sectionId: "sec-1",
      gender: "MALE",
      dob: new Date("2019-05-01T00:00:00Z"),
      emergencyContactPhone: "9876543210",
    });
    expect(prisma().guardian.create.mock.calls[0][0].data).toMatchObject({ firstName: "Ramesh", lastName: "Kumar Gupta", relation: "Father", phone: "9876543210" });
    expect(prisma().studentGuardian.create.mock.calls[0][0].data).toEqual({ studentId: "stu-1", guardianId: "g-1", isPrimary: true });
    expect(prisma().admissionEnquiry.update.mock.calls[0][0].data).toMatchObject({ stage: "ADMITTED", studentId: "stu-1" });
  });

  it("refuses an admission number already in use", async () => {
    prisma().student.findUnique.mockResolvedValue({ id: "other" });
    expect(await admitEnquiry("enq-1", validAdmit)).toEqual({ error: "This admission number is already in use." });
    expect(prisma().student.create).not.toHaveBeenCalled();
  });

  it("won't admit the same family twice", async () => {
    prisma().admissionEnquiry.findFirst.mockResolvedValue({ ...enquiry, stage: "ADMITTED", studentId: "stu-1" });
    expect(await admitEnquiry("enq-1", validAdmit)).toEqual({ error: "This family has already been admitted." });
  });

  it("needs permission to add students as well as manage admissions", async () => {
    actionEnv.session = sessionFor("ACADEMIC_COORDINATOR");
    expect((await admitEnquiry("enq-1", validAdmit)).success).toBeDefined();
  });
});

describe("deleteEnquiry", () => {
  it("keeps enquiries that became students", async () => {
    prisma().admissionEnquiry.findFirst.mockResolvedValue({ ...enquiry, studentId: "stu-1" });
    expect(await deleteEnquiry("enq-1")).toEqual({ error: "This enquiry became a student record, so it is kept for history." });
    expect(prisma().admissionEnquiry.delete).not.toHaveBeenCalled();
  });
});

describe("untouched form fields", () => {
  it("get a plain-language message, not a schema error", async () => {
    expect(await createEnquiry({ source: "WALK_IN" })).toEqual({ error: "Enter the child's first name" });
    expect(await createEnquiry({ studentFirstName: "Aarav", guardianName: "Ramesh", source: "WALK_IN" })).toEqual({ error: "Enter a valid 10-digit Indian mobile number" });
  });
});
