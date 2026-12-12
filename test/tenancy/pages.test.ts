/**
 * Every page of the app, rendered to HTML the way a browser would receive it,
 * as each role of a school: plain, with the school's own ids, and with another
 * school's ids in the URL and the query string. The HTML may contain nothing
 * of another school's (the foreign ids we put in the URL may be echoed back,
 * e.g. in a link, but no names or other rows of theirs).
 */
import { readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import type { UserRole } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { unguardedPrisma as db } from "@/lib/db";
import { REPORTS } from "@/lib/reports/registry";
import { buildOwnership, findLeaks, loadSampleIds, loadSchools, loginsByRole, ownHits, sampleId, signInAs, signOut, writeLeakReport, type SampleIds, type School } from "./harness";
import { modelFor } from "./id-fields";

const APP_DIR = resolve(__dirname, "../../src/app");
const RENDER_TIMEOUT_MS = 30_000;
/** Query keys pages read ids from (`/conduct?student=…`, `/attendance?classId=…`). */
const QUERY_KEYS = ["student", "studentId", "classId", "sectionId", "class", "section", "staff", "staffId", "subject", "subjectId", "exam", "examId", "route", "routeId", "year", "teacher", "child", "id"];
/** Public pages behind a signed token (ID card check, password reset): not a school user's view. */
const SKIP = /\[token\]/;

type PageDef = { file: string; route: string; params: string[] };
type Page = (props: { params: Promise<Record<string, string>>; searchParams: Promise<Record<string, string>> }) => ReactNode | Promise<ReactNode>;

function listPages(): PageDef[] {
  const out: PageDef[] = [];
  (function walk(dir: string) {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) {
        if (f !== "api") walk(p);
      } else if (f === "page.tsx") {
        const route = "/" + relative(APP_DIR, dir).split(/[\\/]/).filter((s) => s && !/^\(.*\)$/.test(s)).join("/");
        if (!SKIP.test(route)) out.push({ file: p, route, params: [...route.matchAll(/\[(\w+)\]/g)].map((m) => m[1]) });
      }
    }
  })(APP_DIR);
  return out.sort((a, b) => a.route.localeCompare(b.route));
}

class NavigationRefusal extends Error {}
const isNavigation = (err: unknown) => /NEXT_(REDIRECT|NOT_FOUND)/.test(String((err as Error)?.message ?? err));

/** Renders a page (and every async component under it) to HTML. Throws NavigationRefusal on redirect()/notFound(). */
async function render(page: Page, params: Record<string, string>, searchParams: Record<string, string>): Promise<string> {
  let element: ReactNode;
  try {
    element = await page({ params: Promise.resolve(params), searchParams: Promise.resolve(searchParams) });
  } catch (err) {
    if (isNavigation(err)) throw new NavigationRefusal();
    throw err;
  }
  let navigated = false;
  const stream = await renderToReadableStream(createElement("div", null, element), {
    onError: (err) => {
      if (isNavigation(err)) navigated = true;
    },
  });
  await Promise.race([stream.allReady, new Promise((_, fail) => setTimeout(() => fail(new Error("render timed out")), RENDER_TIMEOUT_MS))]);
  const html = await new Response(stream).text();
  if (navigated) throw new NavigationRefusal();
  return html;
}

let schools: School[];
let owner: Map<string, string>;
let samples: SampleIds;
const findings = {
  leaks: [] as string[],
  crashed: [] as string[],
  /** Pages with ids in the URL that a School Admin couldn't open even with the school's own ids: not really exercised. */
  ownIdsRefusedForAdmin: [] as string[],
  /** Pages with ids in the URL that opened with another school's ids (and showed none of its data): worth a look. */
  foreignIdsRendered: [] as string[],
};
const stats = { rendered: 0, refused: 0, own: 0 };

beforeAll(async () => {
  schools = await loadSchools();
  owner = await buildOwnership(schools);
  samples = await loadSampleIds(schools);
}, 300_000);
afterAll(() => {
  signOut();
  writeLeakReport("pages", { ...findings, stats: [JSON.stringify(stats)] });
});

/** The page's id parameters filled from `school`: `/students/[id]` gets one of its students. */
async function paramsFor(def: PageDef, school: School): Promise<Record<string, string>[]> {
  if (def.params.includes("key")) return REPORTS.map((r) => ({ key: r.key }));
  // Exam pages need a paper of that same exam, and marks to print: take both from a real mark.
  if (def.route.startsWith("/exams/[id]")) {
    const mark = await db.examMark.findFirst({ where: { schoolId: school.id }, select: { examSubjectId: true, examSubject: { select: { examId: true } } } });
    if (mark) return [{ id: mark.examSubject.examId, examSubjectId: mark.examSubjectId }];
  }
  const values: Record<string, string> = {};
  for (const name of def.params) {
    // `[id]` takes its table from the folder above it (students/[id] → Student).
    const segments = def.route.split("/");
    const folder = segments[segments.indexOf(`[${name}]`) - 1] ?? "";
    values[name] = sampleId(samples, name === "id" ? modelFor(folder, def.route) : modelFor(name, def.route), school);
  }
  return [values];
}

function queryFor(school: School): Record<string, string> {
  return Object.fromEntries(QUERY_KEYS.map((k) => [k, sampleId(samples, modelFor(k, k === "id" ? "student" : k), school)]));
}

async function sweep(viewer: School, foreign: School, roles: UserRole[] | "all") {
  const logins = await loginsByRole(viewer.id);
  const pages = listPages();
  for (const [role, userId] of logins) {
    if (roles !== "all" && !roles.includes(role)) continue;
    for (const def of pages) {
      const page = ((await import(/* @vite-ignore */ def.file)) as { default: Page }).default;
      const foreignQuery = queryFor(foreign);
      const variants: { label: string; params: Record<string, string>; query: Record<string, string>; foreignIds: Set<string> }[] = [];
      for (const params of def.params.length ? await paramsFor(def, viewer) : [{}]) variants.push({ label: "own", params, query: {}, foreignIds: new Set() });
      for (const params of def.params.length ? await paramsFor(def, foreign) : [{}]) {
        variants.push({ label: "foreign ids", params, query: foreignQuery, foreignIds: new Set([...Object.values(params), ...Object.values(foreignQuery)]) });
      }
      for (const v of variants) {
        await signInAs(userId);
        const where = `${def.route} ${JSON.stringify(v.params)} as ${role} of ${viewer.slug} (${v.label})`;
        let html: string;
        const dynamic = def.params.length > 0 && !def.params.includes("key");
        try {
          html = await render(page, v.params, v.query);
          stats.rendered++;
          if (dynamic && v.label !== "own") findings.foreignIdsRendered.push(where);
        } catch (err) {
          if (err instanceof NavigationRefusal) {
            stats.refused++;
            if (dynamic && v.label === "own" && role === "SCHOOL_ADMIN") findings.ownIdsRefusedForAdmin.push(where);
          } else findings.crashed.push(`${where}: ${String((err as Error).message).slice(0, 160)}`);
          continue;
        }
        // Foreign ids we put in the URL may come back in links or form values; nothing else of theirs may.
        const text = html.replace(/[A-Za-z0-9_-]{20,64}/g, (t) => (v.foreignIds.has(t) ? "" : t));
        stats.own += ownHits(text, viewer, owner);
        for (const leak of findLeaks(text, viewer, schools, owner)) findings.leaks.push(`${where}: ${leak.kind} ${leak.value} of ${leak.owner}`);
      }
    }
  }
}

describe("pages", () => {
  it("as every role of a school, show nothing of another school's — even with its ids in the URL", async () => {
    const alpha = schools.find((s) => s.tag === "ALPHA")!;
    const beta = schools.find((s) => s.tag === "BETA")!;
    const demo = schools.find((s) => !s.tag)!;
    await sweep(alpha, beta, "all");
    // The other way round: the unmarked Demo School must not see the marked copies.
    await sweep(demo, alpha, ["SCHOOL_ADMIN", "TEACHER", "PARENT", "STUDENT"]);
    console.log(`[tenancy] pages: ${stats.rendered} rendered, ${stats.refused} refused (redirect / not found), ${findings.crashed.length} crashed.`);
    expect(stats.rendered).toBeGreaterThan(100);
    expect(stats.own).toBeGreaterThan(0);
    expect(findings.leaks).toEqual([]);
  }, 3_600_000);
});
