import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv, mockDb, mockGuard } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";

vi.mock("@/lib/db", () => mockDb());
vi.mock("@/lib/auth/guard", () => mockGuard());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }));
vi.mock("@/lib/question-bank.server", () => ({ questionScope: vi.fn().mockResolvedValue(true) }));
import { questionScope } from "@/lib/question-bank.server";
import { saveBankQuestion, createQuestionPaper } from "./question-bank";

const question = { classId: "class-1", subjectId: "subject-1", chapter: "Fractions", text: "Simplify 6/8.", answer: "3/4", difficulty: "Easy", marks: 1 };
const paper = { classId: "class-1", subjectId: "subject-1", title: "Practice assessment", durationMinutes: 30, questionIds: ["q-1", "q-2"] };
describe("question bank authorisation and paper snapshots", () => {
  beforeEach(() => { actionEnv.db.reset(); actionEnv.session = sessionFor("TEACHER"); vi.mocked(questionScope).mockResolvedValue(true); });
  it("does not expose the question bank to parents", async () => { actionEnv.session = sessionFor("PARENT"); await expect(saveBankQuestion(question)).rejects.toThrow("permission"); });
  it("rejects a class/subject outside the teacher's school or assignments", async () => { vi.mocked(questionScope).mockResolvedValue(false); expect((await saveBankQuestion(question)).error).toContain("you teach"); expect(actionEnv.db.prisma.questionBankItem.create).not.toHaveBeenCalled(); });
  it("does not let a teacher edit another author's question", async () => { actionEnv.db.prisma.questionBankItem.findFirst.mockResolvedValue({ ...question, id: "q-1", createdById: "other" }); expect((await saveBankQuestion(question, "q-1")).error).toContain("your own"); });
  it("rejects duplicate question ids rather than double-counting marks", async () => { expect((await createQuestionPaper({ ...paper, questionIds: ["q-1", "q-1"] })).error).toContain("once"); expect(actionEnv.db.prisma.questionPaper.create).not.toHaveBeenCalled(); });
  it("rejects missing, archived or mismatched-class questions", async () => { actionEnv.db.prisma.questionBankItem.findMany.mockResolvedValue([{ ...question, id: "q-1" }]); expect((await createQuestionPaper(paper)).error).toContain("unavailable"); expect(actionEnv.db.prisma.questionBankItem.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ schoolId: "school-1", classId: "class-1", subjectId: "subject-1", isActive: true }) })); });
  it("saves the requested order and complete question snapshots", async () => {
    actionEnv.db.prisma.questionBankItem.findMany.mockResolvedValue([{ ...question, id: "q-2", text: "Second question", answer: "Second answer", marks: 3 }, { ...question, id: "q-1" }]);
    actionEnv.db.prisma.questionPaper.create.mockResolvedValue({ id: "paper-1", title: paper.title });
    expect((await createQuestionPaper(paper)).id).toBe("paper-1");
    expect(actionEnv.db.prisma.questionPaper.create).toHaveBeenCalledWith({ data: expect.objectContaining({ schoolId: "school-1", createdById: "user-1", items: [{ id: "q-1", text: question.text, answer: question.answer, marks: 1 }, { id: "q-2", text: "Second question", answer: "Second answer", marks: 3 }] }) });
  });
});
