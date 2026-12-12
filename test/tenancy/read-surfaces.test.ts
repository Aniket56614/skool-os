/**
 * What a signed-in school user can read: dashboards, every report, every AI
 * assistant tool and every API download. Run as each role of each school,
 * and checked for any id or name belonging to another school.
 */
import { readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { NextRequest } from "next/server";
import type { UserRole } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { unguardedPrisma as db } from "@/lib/db";
import { getAdminDashboardData } from "@/lib/dashboard/admin";
import { getExecutiveDashboardData } from "@/lib/dashboard/executive";
import { REPORTS, canViewReport } from "@/lib/reports/registry";
import { runReport, loadFilterOptions } from "@/lib/reports/run";
import { executeTool, toolsForSession } from "@/lib/ai/tools";
import type { SessionPayload } from "@/lib/auth/session";
import { buildOwnership, findLeaks, writeLeakReport, loadSchools, loginsByRole, ownHits, serialize, signInAs, signOut, type Leak, type School } from "./harness";

let schools: School[];
let owner: Map<string, string>;
let logins: Map<string, Map<UserRole, string>>;

beforeAll(async () => {
  schools = await loadSchools();
  owner = await buildOwnership(schools);
  logins = new Map();
  for (const s of schools) logins.set(s.slug, await loginsByRole(s.id));
}, 300_000);
const leakLogs: LeakLog[] = [];
afterAll(() => {
  signOut();
  writeLeakReport("read-surfaces", Object.fromEntries(leakLogs.map((l) => [l.name, l.found])));
});

/** Leaks found per surface, reported together so one run shows every problem. */
class LeakLog {
  readonly found: string[] = [];
  own = 0;
  constructor(readonly name: string) {
    leakLogs.push(this);
  }
  check(label: string, output: unknown, viewer: School) {
    const text = typeof output === "string" ? output : serialize(output);
    this.own += ownHits(text, viewer, owner);
    for (const l of findLeaks(text, viewer, schools, owner)) this.found.push(`${label}: ${describeLeak(l)}`);
  }
}
const describeLeak = (l: Leak) => (l.kind === "id" ? `row ${l.value} of ${l.owner}` : `${l.owner} name in "${l.value}"`);

async function each(fn: (viewer: School, role: UserRole, session: SessionPayload) => Promise<void>) {
  for (const viewer of schools) {
    for (const [role, userId] of logins.get(viewer.slug)!) {
      const session = await signInAs(userId);
      await fn(viewer, role, session);
    }
  }
}

/**
 * Search terms naming people and classes that every school has (in its own
 * marked form): "Aditya Pillai" is BETA_Aditya BETA_Pillai in Beta. A tool
 * that searched across schools would answer with another school's marked
 * names, while echoing the unmarked search term back is harmless.
 */
async function sharedNames() {
  const template = schools.find((s) => !s.tag)!.id;
  const [students, staff, classes] = await Promise.all([
    db.student.findMany({ where: { schoolId: template }, select: { firstName: true, lastName: true }, take: 3 }),
    db.staff.findMany({ where: { schoolId: template }, select: { firstName: true, lastName: true }, take: 3 }),
    db.schoolClass.findMany({ where: { schoolId: template }, select: { name: true }, take: 2 }),
  ]);
  return [...students, ...staff].flatMap((p) => [`${p.firstName} ${p.lastName}`, p.firstName]).concat(classes.map((c) => c.name));
}

describe("dashboards", () => {
  it("show only the signed-in school", async () => {
    const log = new LeakLog(expect.getState().currentTestName!);
    await each(async (viewer, role, session) => {
      if (!session.schoolId || ["PARENT", "STUDENT", "DRIVER"].includes(role)) return;
      log.check(`admin dashboard as ${role} of ${viewer.slug}`, await getAdminDashboardData(session.schoolId, session, session.userId), viewer);
      log.check(`executive dashboard as ${role} of ${viewer.slug}`, await getExecutiveDashboardData(session.schoolId), viewer);
    });
    expect(log.found).toEqual([]);
    expect(log.own).toBeGreaterThan(0);
  });
});

describe("reports", () => {
  it("every report, as every role allowed to run it, shows only that school", async () => {
    const log = new LeakLog(expect.getState().currentTestName!);
    let runs = 0;
    await each(async (viewer, role, session) => {
      for (const report of REPORTS.filter((r) => canViewReport(session, r))) {
        const run = await runReport(report.key, session, {});
        runs++;
        log.check(`report ${report.key} as ${role} of ${viewer.slug}`, run, viewer);
        log.check(`report ${report.key} filters as ${role} of ${viewer.slug}`, await loadFilterOptions(session.schoolId!, report.filters), viewer);
      }
    });
    expect(log.found).toEqual([]);
    expect(runs).toBeGreaterThan(0);
    expect(log.own).toBeGreaterThan(0);
  });

  it("filter values naming another school's class, section or student find nothing of theirs", async () => {
    const log = new LeakLog(expect.getState().currentTestName!);
    await each(async (viewer, role, session) => {
      if (role !== "SCHOOL_ADMIN") return;
      const other = schools.find((s) => s.id !== viewer.id)!;
      const [cls, section, student, staff] = await Promise.all([
        db.schoolClass.findFirst({ where: { schoolId: other.id } }),
        db.section.findFirst({ where: { schoolId: other.id } }),
        db.student.findFirst({ where: { schoolId: other.id } }),
        db.staff.findFirst({ where: { schoolId: other.id } }),
      ]);
      const params = { classId: cls!.id, sectionId: section!.id, studentId: student!.id, staffId: staff!.id, class: cls!.id, section: section!.id };
      for (const report of REPORTS.filter((r) => canViewReport(session, r))) {
        const run = await runReport(report.key, session, params);
        // The ids we passed in may be echoed back as the chosen filter; nothing else of theirs may appear.
        const echo = new Set(Object.values(params));
        log.check(`report ${report.key} with ${other.slug} filters`, serialize(run).replace(/[A-Za-z0-9_-]{20,64}/g, (t) => (echo.has(t) ? "" : t)), viewer);
      }
    });
    expect(log.found).toEqual([]);
  });
});

describe("AI assistant tools", () => {
  it("every tool, as every role, answers only from that school — even when asked about another school's people", async () => {
    const log = new LeakLog(expect.getState().currentTestName!);
    let calls = 0;
    const names = await sharedNames();
    await each(async (viewer, role, session) => {
      for (const tool of toolsForSession(session)) {
        const props = Object.entries((tool.parameters as { properties?: Record<string, { type?: string }> }).properties ?? {});
        const argSets: Record<string, unknown>[] = [{}];
        for (const name of names) argSets.push(Object.fromEntries(props.filter(([, p]) => p.type === "string").map(([k]) => [k, name])));
        for (const args of argSets) {
          calls++;
          log.check(`tool ${tool.name}(${JSON.stringify(args)}) as ${role} of ${viewer.slug}`, await executeTool(session, tool.name, JSON.stringify(args)), viewer);
        }
      }
    });
    expect(calls).toBeGreaterThan(0);
    expect(log.found).toEqual([]);
    expect(log.own).toBeGreaterThan(0);
  });
});

describe("API downloads", () => {
  const apiDir = resolve(__dirname, "../../src/app/api");
  const routes = (function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : f === "route.ts" ? [p] : [];
    });
  })(apiDir).filter((p) => !/[\\/](cron|uploadthing)[\\/]/.test(p));

  /** Response body as text; spreadsheets are unzipped so their cells can be checked. */
  async function bodyText(res: Response): Promise<string> {
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) return Object.values(unzipSync(bytes)).map((f) => strFromU8(f)).join("\n");
    return Buffer.from(bytes).toString("latin1");
  }

  it("every GET route, as every role, returns only that school's data (or refuses)", async () => {
    const log = new LeakLog(expect.getState().currentTestName!);
    let ok = 0;
    await each(async (viewer, role) => {
      const other = schools.find((s) => s.id !== viewer.id)!;
      const [invoice, otherSchool] = await Promise.all([db.invoice.findFirst({ where: { schoolId: other.id } }), db.school.findUnique({ where: { id: other.id } })]);
      for (const file of routes) {
        const mod = (await import(/* @vite-ignore */ file)) as { GET?: (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response> };
        if (!mod.GET) continue;
        const path = relative(apiDir, file).replace(/\\/g, "/").replace(/\/route\.ts$/, "");
        const paramSets: Record<string, string>[] = path.includes("[key]")
          ? REPORTS.map((r) => ({ key: r.key }))
          : path.includes("[kind]")
            ? ["staff", "student-attendance", "staff-attendance", "opening-balances", "fee-payments"].map((kind) => ({ kind }))
            : path.includes("[id]")
              ? [{ id: invoice?.id ?? "none" }, { id: otherSchool!.id }]
              : [{}];
        for (const params of paramSets) {
          const url = `http://localhost/api/${path.replace(/\[(\w+)\]/g, (_m, k: string) => params[k])}`;
          let res: Response;
          try {
            res = await mod.GET(new NextRequest(url), { params: Promise.resolve(params) });
          } catch (err) {
            if ((err as Error).name === "NavigationThrow" || /NEXT_/.test((err as Error).message)) continue;
            throw new Error(`${url} as ${role} of ${viewer.slug} threw: ${(err as Error).message}`);
          }
          if (res.status === 200) ok++;
          log.check(`GET ${url} as ${role} of ${viewer.slug} (${res.status})`, await bodyText(res), viewer);
        }
      }
    });
    expect(ok).toBeGreaterThan(0);
    expect(log.found).toEqual([]);
    expect(log.own).toBeGreaterThan(0);
  });
});
