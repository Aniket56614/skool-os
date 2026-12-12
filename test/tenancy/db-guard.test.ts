/**
 * The tenant guard in `src/lib/db.ts`, on the real client and database: signed
 * in to one school, every per-school table reads, counts, updates and deletes
 * only that school's rows, and refuses to create rows for another school.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma, unguardedPrisma as db } from "@/lib/db";
import { TENANT_MODELS } from "@/lib/tenant-scope";
import { loadSchools, loginsByRole, signInAs, signOut, type School } from "./harness";
import { byName, delegateName } from "./schools";

type Delegate = {
  findMany: (a?: object) => Promise<Record<string, unknown>[]>;
  findFirst: (a?: object) => Promise<Record<string, unknown> | null>;
  findUnique: (a: object) => Promise<Record<string, unknown> | null>;
  count: (a?: object) => Promise<number>;
  updateMany: (a: object) => Promise<{ count: number }>;
  deleteMany: (a: object) => Promise<{ count: number }>;
  groupBy: (a: object) => Promise<Record<string, unknown>[]>;
};
const delegate = (client: unknown, model: string) => (client as Record<string, Delegate>)[delegateName(byName.get(model)!)];
const models = [...TENANT_MODELS].sort();

let schools: School[];
let viewer: School;

beforeAll(async () => {
  schools = await loadSchools();
  viewer = schools.find((s) => s.tag === "ALPHA")!;
  const admin = (await loginsByRole(viewer.id)).get("SCHOOL_ADMIN")!;
  await signInAs(admin);
});
afterAll(signOut);

describe.each(models)("%s", (model) => {
  it("reads and counts only the signed-in school's rows", async () => {
    const all = await delegate(db, model).count();
    const mine = await delegate(db, model).count({ where: { schoolId: viewer.id } });
    const rows = await delegate(prisma, model).findMany({ select: { schoolId: true } });
    expect(rows.every((r) => r.schoolId === viewer.id)).toBe(true);
    expect(rows.length).toBe(mine);
    expect(await delegate(prisma, model).count()).toBe(mine);
    // Asking for another school outright still only finds nothing.
    for (const other of schools.filter((s) => s.id !== viewer.id)) {
      expect(await delegate(prisma, model).count({ where: { schoolId: other.id } })).toBe(0);
      const grouped = await delegate(prisma, model).groupBy({ by: ["schoolId"], where: { schoolId: other.id }, _count: { _all: true } });
      expect(grouped).toEqual([]);
    }
    if (all > mine) expect(all).toBeGreaterThan(rows.length);
  });

  it("can't find, update or delete another school's rows by id", async () => {
    if (!byName.get(model)!.fields.some((f) => f.name === "id")) return;
    const others = await delegate(db, model).findMany({ where: { schoolId: { not: viewer.id } }, select: { id: true }, take: 20 });
    if (others.length === 0) return;
    const ids = others.map((r) => r.id);
    for (const id of ids.slice(0, 5)) {
      expect(await delegate(prisma, model).findUnique({ where: { id } })).toBeNull();
      expect(await delegate(prisma, model).findFirst({ where: { id } })).toBeNull();
    }
    expect((await delegate(prisma, model).updateMany({ where: { id: { in: ids } }, data: {} })).count).toBe(0);
    expect((await delegate(prisma, model).deleteMany({ where: { id: { in: ids } } })).count).toBe(0);
    expect(await delegate(db, model).count({ where: { id: { in: ids } } })).toBe(ids.length);
  });
});

describe("writes naming another school", () => {
  it("are refused for every per-school table", async () => {
    const other = schools.find((s) => s.tag === "BETA")!;
    const accepted: string[] = [];
    const refusedWith = async (write: () => Promise<unknown>) => {
      try {
        await write();
        return null;
      } catch (err) {
        return (err as Error).message;
      }
    };
    for (const model of models) {
      const d = (prisma as unknown as Record<string, { create: (a: object) => Promise<unknown>; update: (a: object) => Promise<unknown> }>)[delegateName(byName.get(model)!)];
      // `schoolId` is checked before Prisma validates the rest, so an otherwise incomplete row is enough.
      const created = await refusedWith(() => d.create({ data: { schoolId: other.id } }));
      if (!created?.includes("another school")) accepted.push(`${model}.create: ${created ?? "succeeded"}`);
      const row = await delegate(db, model).findFirst({ where: { schoolId: viewer.id }, select: { id: true } });
      if (row && byName.get(model)!.fields.some((f) => f.name === "id")) {
        const moved = await refusedWith(() => d.update({ where: { id: row.id }, data: { schoolId: other.id } }));
        if (!moved?.includes("another school")) accepted.push(`${model}.update: ${moved ?? "succeeded"}`);
      }
    }
    expect(accepted).toEqual([]);
  });
});
