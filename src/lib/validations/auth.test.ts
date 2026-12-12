import { describe, expect, it } from "vitest";
import { passwordSchema } from "./auth";
import { generateTempPassword } from "@/lib/auth/password";

describe("passwordSchema", () => {
  it("accepts a password with upper, lower, number and special character", () => {
    expect(passwordSchema.safeParse("Maple#2026").success).toBe(true);
  });

  it.each([
    ["Ab1!", "at least 8 characters"],
    ["maple#2026", "uppercase"],
    ["MAPLE#2026", "lowercase"],
    ["Maple#abcd", "number"],
    ["Maple2026", "special character"],
    ["Maple 2026", "special character"],
  ])("rejects %s (%s)", (password, problem) => {
    const result = passwordSchema.safeParse(password);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toContain(problem);
  });

  it("is met by generated temporary passwords", () => {
    for (let i = 0; i < 50; i++) expect(passwordSchema.safeParse(generateTempPassword()).success).toBe(true);
  });
});
