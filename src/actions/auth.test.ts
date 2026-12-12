import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";

/** In-memory stand-in for the Postgres-backed counters in src/lib/rate-limit.ts. */
const counters = new Map<string, number>();

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/rate-limit", () => ({
  clientIp: async () => "203.0.113.7",
  consumeRateLimit: async (key: string, limit: number, windowSeconds: number) => {
    const count = (counters.get(key) ?? 0) + 1;
    counters.set(key, count);
    return count <= limit ? { ok: true } : { ok: false, retryAfterSeconds: windowSeconds };
  },
  refundRateLimit: async (key: string) => {
    const count = counters.get(key) ?? 0;
    if (count > 0) counters.set(key, count - 1);
  },
  resetRateLimit: async (key: string) => {
    counters.delete(key);
  },
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  },
}));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({
  createSession: vi.fn(),
  destroySession: vi.fn(),
  credentialFingerprint: () => "fp",
}));
vi.mock("@/lib/auth/guard", () => ({ assertAuthenticated: vi.fn() }));
vi.mock("@/lib/auth/password", () => ({
  hashPassword: async (p: string) => `hash:${p}`,
  verifyPassword: async (p: string, h: string) => h === `hash:${p}`,
  isPasswordStrongEnough: () => true,
}));
vi.mock("@/lib/login-events", () => ({ recordLoginEvent: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(), passwordResetEmail: vi.fn() }));
vi.mock("@/lib/app-url", () => ({ deviceReachableAppUrl: () => "https://app.test" }));

import { login } from "./auth";
import { createSession } from "@/lib/auth/session";

const PASSWORD = "Right#Pass1";
const EMAIL = "teacher@school.test";
const user = () => ({
  id: "u-1",
  email: EMAIL,
  name: "Teacher",
  role: "TEACHER",
  schoolId: "school-1",
  passwordHash: `hash:${PASSWORD}`,
  sessionEpoch: 0,
  isActive: true,
  school: { isActive: true },
  staff: null,
  guardian: null,
  student: null,
});

const prisma = () => actionEnv.db.prisma;

beforeEach(() => {
  process.env.AUTH_SECRET = "test-secret-at-least-16-chars";
  counters.clear();
  actionEnv.db.reset();
  vi.mocked(createSession).mockClear();
  vi.mocked(createSession).mockResolvedValue(undefined);
  prisma().user.findUnique.mockImplementation(async () => user());
});

describe("sign-in availability", () => {
  it.each([
    ["AUTH_SECRET", ""],
    ["AUTH_SECRET", "too-short"],
    ["DATABASE_URL", ""],
  ])("reports invalid %s configuration without querying the database or issuing a session", async (key, value) => {
    vi.stubEnv(key, value);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await login({ email: EMAIL, password: PASSWORD })).error).toMatch(/not configured/);
      expect(prisma().user.findUnique).not.toHaveBeenCalled();
      expect(createSession).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
      log.mockRestore();
    }
  });

  it("reports a database outage without leaking internal details", async () => {
    prisma().user.findUnique.mockRejectedValueOnce(new Error("private database connection details"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await login({ email: EMAIL, password: PASSWORD })).toEqual({
        error: "Sign-in is temporarily unavailable. Please try again later.",
      });
      expect(createSession).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it("still creates a session and redirects after successful authentication", async () => {
    await expect(login({ email: EMAIL, password: PASSWORD }, "/messages")).rejects.toThrow("NEXT_REDIRECT:/messages");
    expect(createSession).toHaveBeenCalledWith(expect.objectContaining({ userId: "u-1", role: "TEACHER" }));
  });
});

describe("sign-in lockout", () => {
  it("locks the account after 5 wrong passwords, even for the right one", async () => {
    for (let i = 0; i < 5; i++) {
      expect((await login({ email: EMAIL, password: "wrong" })).error).toBe("Invalid email or password.");
    }
    expect((await login({ email: EMAIL, password: PASSWORD })).error).toMatch(/Too many failed sign-in attempts/);
  });

  it("clears earlier failures once the password is right", async () => {
    for (let i = 0; i < 4; i++) await login({ email: EMAIL, password: "wrong" });
    await expect(login({ email: EMAIL, password: PASSWORD })).rejects.toThrow("NEXT_REDIRECT:/dashboard");
    expect(counters.get(`login:email:${EMAIL}`)).toBeUndefined();
  });
});
