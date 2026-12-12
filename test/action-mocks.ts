import { vi } from "vitest";
import type { SessionPayload } from "@/lib/auth/session";
import type { createPrismaMock } from "./prisma-mock";

/**
 * Shared state for server-action tests. Each test file registers the module
 * mocks below with `vi.mock(...)` (which Vitest hoists), and they all read
 * from this object so a test can swap the signed-in session or inspect
 * database calls.
 */
export const actionEnv: {
  db: ReturnType<typeof createPrismaMock>;
  session: SessionPayload;
} = { db: null!, session: null! };

export async function mockDb() {
  const { createPrismaMock } = await import("./prisma-mock");
  actionEnv.db = createPrismaMock();
  return { prisma: actionEnv.db.prisma };
}

export async function mockGuard() {
  const { fakeAssertPermission } = await import("./session");
  return { assertPermission: vi.fn(fakeAssertPermission(() => actionEnv.session)) };
}
