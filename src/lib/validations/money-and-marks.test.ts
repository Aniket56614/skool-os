import { describe, expect, it } from "vitest";
import { feeConcessionSchema, lateFeeRuleSchema, recordPaymentSchema, recordRefundSchema } from "./fee";
import { enterExamMarksSchema, examSchema, examSubjectSchema } from "./exam";
import { markStudentAttendanceSchema } from "./attendance";

describe("fee validation", () => {
  const payment = { studentId: "s1", academicYearId: "y1", amount: "1500", paymentDate: "2026-06-01", mode: "CASH" };

  it("coerces form strings into a payment", () => {
    const parsed = recordPaymentSchema.parse(payment);
    expect(parsed.amount).toBe(1500);
    expect(parsed.paymentDate).toBeInstanceOf(Date);
  });

  it.each(["0", "-10", "abc"])("rejects a payment amount of %s", (amount) => {
    expect(recordPaymentSchema.safeParse({ ...payment, amount }).success).toBe(false);
  });

  it("rejects unknown payment modes", () => {
    expect(recordPaymentSchema.safeParse({ ...payment, mode: "BITCOIN" }).success).toBe(false);
  });

  it("requires a positive refund amount and a reason", () => {
    expect(recordRefundSchema.safeParse({ paymentId: "p1", amount: 0, reason: "x" }).success).toBe(false);
    expect(recordRefundSchema.safeParse({ paymentId: "p1", amount: 100, reason: "   " }).success).toBe(false);
    expect(recordRefundSchema.safeParse({ paymentId: "p1", amount: 100, reason: "Duplicate" }).success).toBe(true);
  });

  it("requires positive concession and late fee values", () => {
    expect(feeConcessionSchema.safeParse({ name: "Sibling", type: "DISCOUNT", valueType: "PERCENTAGE", value: 0 }).success).toBe(false);
    expect(lateFeeRuleSchema.safeParse({ name: "Late", valueType: "FLAT", value: -1 }).success).toBe(false);
    expect(lateFeeRuleSchema.safeParse({ name: "Late", gracePeriodDays: -1, valueType: "FLAT", value: 10 }).success).toBe(false);
  });
});

describe("exam validation", () => {
  it("rejects an exam that ends before it starts", () => {
    expect(examSchema.safeParse({ name: "Mid-term", academicYearId: "y1", startDate: "2026-09-10", endDate: "2026-09-09" }).success).toBe(false);
  });

  it("rejects passing marks above max marks", () => {
    const result = examSubjectSchema.safeParse({ classId: "c1", subjectId: "sub1", maxMarks: 50, passingMarks: 60 });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(["passingMarks"]);
  });

  it("requires marks or an absent flag for each student", () => {
    expect(enterExamMarksSchema.safeParse({ examSubjectId: "es1", entries: [{ studentId: "s1" }] }).success).toBe(false);
    expect(enterExamMarksSchema.safeParse({ examSubjectId: "es1", entries: [{ studentId: "s1", isAbsent: true }] }).success).toBe(true);
    expect(enterExamMarksSchema.safeParse({ examSubjectId: "es1", entries: [{ studentId: "s1", marksObtained: 0 }] }).success).toBe(true);
  });

  it("rejects negative marks", () => {
    expect(enterExamMarksSchema.safeParse({ examSubjectId: "es1", entries: [{ studentId: "s1", marksObtained: -1 }] }).success).toBe(false);
  });
});

describe("attendance validation", () => {
  it("rejects unknown statuses and empty registers", () => {
    expect(markStudentAttendanceSchema.safeParse({ sectionId: "sec1", date: "2026-09-27", entries: [] }).success).toBe(false);
    expect(
      markStudentAttendanceSchema.safeParse({ sectionId: "sec1", date: "2026-09-27", entries: [{ studentId: "s1", status: "HOLIDAY" }] }).success
    ).toBe(false);
  });
});
