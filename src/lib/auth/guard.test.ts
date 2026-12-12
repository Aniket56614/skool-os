import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../../test/action-mocks";

vi.mock("@/lib/db", async () => ({ ...(await (await import("../../../test/action-mocks")).mockDb()), registerWriteGuard: vi.fn() }));
vi.mock("./session", () => ({
  getSession: async () => ({ userId: "user-1", email: "t@school.test", name: "T", role: "TEACHER", schoolId: "school-1", staffId: "staff-1", fingerprint: "fp" }),
  credentialFingerprint: () => "fp",
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  },
}));
vi.mock("@/lib/platform-settings", () => ({ maintenanceFor: async () => null }));
vi.mock("@/lib/features", () => ({ isFeatureEnabled: () => false }));

import { assertAuthenticated, assertPermission, authorizeRoute, TEMPORARY_PASSWORD_ERROR } from "./guard";

function signedInWith({ mustChangePassword }: { mustChangePassword: boolean }) {
  actionEnv.db.prisma.user.findUnique.mockResolvedValue({
    email: "t@school.test",
    role: "TEACHER",
    schoolId: "school-1",
    isActive: true,
    passwordHash: "hash",
    sessionEpoch: 0,
    school: { isActive: true, plan: "ADVANCED", planExpiresAt: null, extraModules: [], disabledModules: [], readOnlyUntil: null, readOnlyMessage: null, earlyAccess: [] },
    staff: { id: "staff-1" },
    platformRole: null,
    mustChangePassword,
  });
}

beforeEach(() => actionEnv.db.reset());

describe("temporary password", () => {
  it("refuses server actions until the user chooses their own password", async () => {
    signedInWith({ mustChangePassword: true });
    await expect(assertAuthenticated()).rejects.toThrow(TEMPORARY_PASSWORD_ERROR);
    await expect(assertPermission("students.view")).rejects.toThrow(TEMPORARY_PASSWORD_ERROR);
  });

  it("still lets them change the password itself", async () => {
    signedInWith({ mustChangePassword: true });
    await expect(assertAuthenticated({ allowTemporaryPassword: true })).resolves.toMatchObject({ userId: "user-1" });
  });

  it("refuses API routes (exports) too", async () => {
    signedInWith({ mustChangePassword: true });
    const auth = await authorizeRoute("students.view", { requireSchool: true });
    expect(auth.ok).toBe(false);
    if (!auth.ok) {
      expect(auth.response.status).toBe(403);
      expect(await auth.response.json()).toEqual({ error: TEMPORARY_PASSWORD_ERROR });
    }
  });

  it("lets everything through once the password is their own", async () => {
    signedInWith({ mustChangePassword: false });
    await expect(assertPermission("students.view")).resolves.toMatchObject({ role: "TEACHER" });
    expect((await authorizeRoute("students.view", { requireSchool: true })).ok).toBe(true);
  });
});
