import { AsyncLocalStorage } from "node:async_hooks";
import { PrismaClient } from "@prisma/client";
import { sessionSchoolId } from "@/lib/auth/session";
import { TENANT_MODELS, scopeToSchool } from "@/lib/tenant-scope";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  basePrisma: PrismaClient | undefined;
};

/** The raw client, without the read-only guard. Only for writes a read-only session must still make (ending it). */
export const unguardedPrisma =
  globalForPrisma.basePrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
    // Every query in an interactive transaction is a round trip to the
    // database (~0.5s to the hosted Postgres), and recording a payment runs
    // ten or so of them. Prisma's 5s default aborts and rolls those back.
    transactionOptions: { maxWait: 10_000, timeout: 30_000 },
  });

const WRITE_OPERATIONS = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
  "delete",
  "deleteMany",
]);

let isWriteBlocked: () => Promise<string | null> = async () => null;

/**
 * Lets the auth guard decide whether the current request may write (it can't
 * be imported here without a cycle). The check returns why writes are refused
 * (a read-only support session, maintenance), or null to allow them.
 */
export function registerWriteGuard(check: () => Promise<string | null>) {
  isWriteBlocked = check;
}

const systemWork = new AsyncLocalStorage<true>();

/**
 * Runs background work that belongs to the platform, not to whoever's request
 * happened to trigger it (e.g. sending a scheduled announcement on a page
 * load), so a read-only or maintenance session doesn't block its writes.
 */
export function asSystem<T>(work: () => Promise<T>): Promise<T> {
  // Awaited inside the store: Prisma queries only run once `.then` is called.
  return systemWork.run(true, async () => await work());
}

const crossSchoolWork = new AsyncLocalStorage<true>();

/**
 * Runs work that must see another school's rows from inside a school user's
 * request — e.g. the public ID card page, opened by whoever scans the card.
 * Keep these rare and obvious: everything else is scoped to the user's school.
 */
export function crossSchool<T>(work: () => Promise<T>): Promise<T> {
  // Awaited inside the store: Prisma queries only run once `.then` is called.
  return crossSchoolWork.run(true, async () => await work());
}

/**
 * The school every query in this request is limited to: the signed-in user's
 * school. Null — no scoping — outside a request (cron, scripts), before
 * sign-in, for Super Admins (platform work spans schools), and inside
 * `asSystem` / `crossSchool`.
 */
async function scopedSchoolId(): Promise<string | null> {
  if (systemWork.getStore() || crossSchoolWork.getStore()) return null;
  try {
    return await sessionSchoolId();
  } catch {
    // No request scope (cookies() is unavailable): scripts and jobs.
    return null;
  }
}

export class ReadOnlySessionError extends Error {
  constructor(message = "This is a read-only support session. Changes are not allowed.") {
    super(message);
  }
}

export const prisma =
  globalForPrisma.prisma ??
  (unguardedPrisma.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (WRITE_OPERATIONS.has(operation) && !systemWork.getStore()) {
            const blocked = await isWriteBlocked();
            if (blocked) throw new ReadOnlySessionError(blocked);
          }
          // Tenant isolation: a school user's queries only ever touch their own school.
          const schoolId = TENANT_MODELS.has(model) ? await scopedSchoolId() : null;
          if (!schoolId) return query(args);
          // Called loosely typed: Prisma's per-model args union is too large for TypeScript to relate.
          return (query as (a: unknown) => Promise<unknown>)(scopeToSchool(model, operation, args as never, schoolId));
        },
      },
    },
  }) as unknown as PrismaClient);

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
  globalForPrisma.basePrisma = unguardedPrisma;
}
