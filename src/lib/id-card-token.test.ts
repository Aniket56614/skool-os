import { beforeEach, describe, expect, it } from "vitest";
import { idCardStudentId, idCardToken, isCurrentIdCard } from "./id-card-token";

const student = { id: "stu-1", classId: "class-5", sectionId: "sec-5a", status: "ACTIVE" };

beforeEach(() => {
  process.env.AUTH_SECRET = "test-secret-at-least-16-chars";
});

describe("ID card QR token", () => {
  it("opens for the student's current card", () => {
    const token = idCardToken(student);
    expect(idCardStudentId(token)).toBe("stu-1");
    expect(isCurrentIdCard(token, student)).toBe(true);
  });

  it("stops working once the student is promoted", () => {
    const token = idCardToken(student);
    expect(isCurrentIdCard(token, { ...student, classId: "class-6", sectionId: "sec-6a" })).toBe(false);
    // A new card printed for the new class works.
    const promoted = { ...student, classId: "class-6", sectionId: "sec-6a" };
    expect(isCurrentIdCard(idCardToken(promoted), promoted)).toBe(true);
  });

  it("stops working when the student moves section", () => {
    expect(isCurrentIdCard(idCardToken(student), { ...student, sectionId: "sec-5b" })).toBe(false);
  });

  it.each(["LEFT", "TRANSFERRED", "GRADUATED", "INACTIVE"])("stops working once the student is %s", (status) => {
    expect(isCurrentIdCard(idCardToken(student), { ...student, status })).toBe(false);
  });

  it("rejects a forged or mismatched token", () => {
    expect(isCurrentIdCard("stu-1.forgedsignaturexxxxx", student)).toBe(false);
    expect(isCurrentIdCard(idCardToken({ ...student, id: "stu-2" }), student)).toBe(false);
    expect(idCardStudentId("no-dot")).toBeNull();
  });
});
