import { describe, expect, it } from "vitest";
import { renderLocalizedMessage, sampleLocalization, messageLanguage } from "./languages";

describe("regional-language messages", () => {
  it.each(["hi", "mr"])("requires school approval before using %s", language => {
    const message = renderLocalizedMessage(sampleLocalization("absence"), language, ["en"]);
    expect(message).toMatchObject({ language: "en", fallback: true });
    expect(renderLocalizedMessage(sampleLocalization("absence"), language, ["en", language])).toMatchObject({ language, fallback: false });
  });
  it("preserves exact names, dates and money in approved translations", () => {
    const input = { key: "feeReminder", params: { studentName: "Riya A. Sharma", amount: "₹2,501.50", date: "16 Nov 2026" } };
    for (const language of ["hi", "mr"]) {
      const result = renderLocalizedMessage(input, language, [language])!;
      expect(result.body).toContain(input.params.studentName);
      expect(result.body).toContain(input.params.amount);
      expect(result.body).toContain(input.params.date);
    }
  });
  it("keeps unsupported languages in English and rejects incomplete metadata", () => {
    expect(messageLanguage("ta")).toBe("en");
    expect(renderLocalizedMessage(sampleLocalization("pickup"), "ta", ["ta"])).toMatchObject({ language: "en", fallback: true });
    expect(renderLocalizedMessage({ key: "feeReminder", params: { studentName: "Riya", date: "Today" } }, "hi", ["hi"])).toBeNull();
    expect(renderLocalizedMessage(null, "hi", ["hi"])).toBeNull();
  });
  it("covers each supported event in each language", () => {
    for (const key of ["absence", "feeReminder", "feeOverdue", "pickup"] as const) for (const language of ["en", "hi", "mr"]) {
      const message = renderLocalizedMessage(sampleLocalization(key), language, [language]);
      expect(message?.title).toBeTruthy(); expect(message?.body).toBeTruthy();
    }
  });
});
