/**
 * Positive controls: the suite must fail when isolation really breaks, or a
 * passing run would prove nothing. A query that forgets its school filter,
 * rendered through the same pipeline as the page sweep, is contained by the
 * tenant guard; with the guard switched off (`crossSchool`, the app's own
 * escape hatch) the same check must report the leak.
 */
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crossSchool, prisma, unguardedPrisma as db } from "@/lib/db";
import { executeTool, toolsForSession } from "@/lib/ai/tools";
import { REPORTS, canViewReport } from "@/lib/reports/registry";
import { runReport } from "@/lib/reports/run";
import { buildOwnership, findLeaks, loadSchools, loginsByRole, serialize, signInAs, signOut, type School } from "./harness";

let schools: School[];
let owner: Map<string, string>;
let alpha: School;

beforeAll(async () => {
  schools = await loadSchools();
  owner = await buildOwnership(schools);
  alpha = schools.find((s) => s.tag === "ALPHA")!;
  await signInAs((await loginsByRole(alpha.id)).get("SCHOOL_ADMIN")!);
}, 300_000);
afterAll(signOut);

/** A page with the classic bug: lists students without filtering by school. */
async function CarelessStudentList() {
  const students = await prisma.student.findMany({ select: { id: true, firstName: true, lastName: true }, orderBy: { id: "asc" } });
  return createElement("ul", null, ...students.map((s) => createElement("li", { key: s.id }, createElement("a", { href: `/students/${s.id}` }, `${s.firstName} ${s.lastName}`))));
}

async function renderHtml(element: ReturnType<typeof createElement>) {
  const stream = await renderToReadableStream(element);
  await stream.allReady;
  return new Response(stream).text();
}

describe("positive controls", () => {
  it("the detector recognises other schools' rows by id and by name", async () => {
    const students = await db.student.findMany({ select: { id: true, firstName: true, lastName: true } });
    const leaks = findLeaks(serialize(students), alpha, schools, owner);
    expect(leaks.some((l) => l.kind === "id" && l.owner === "beta-school")).toBe(true);
    expect(leaks.some((l) => l.kind === "id" && l.owner === "demo-school")).toBe(true);
    expect(leaks.some((l) => l.kind === "name" && l.owner === "gamma-school")).toBe(true);
  });

  it("an unfiltered query is contained by the guard, and caught by the page check without it", async () => {
    const guarded = await renderHtml(createElement(CarelessStudentList));
    expect(findLeaks(guarded, alpha, schools, owner)).toEqual([]);
    expect(guarded).toContain("ALPHA_");

    const unguarded = await crossSchool(() => renderHtml(createElement(CarelessStudentList)));
    const leaks = findLeaks(unguarded, alpha, schools, owner);
    expect(new Set(leaks.map((l) => l.owner))).toEqual(new Set(["demo-school", "beta-school", "gamma-school"]));
  });

  it("(information) AI tools and reports filter by school themselves too, so they stay clean even with the guard off", async () => {
    const session = await signInAs((await loginsByRole(alpha.id)).get("SCHOOL_ADMIN")!);
    const outputs: unknown[] = [];
    await crossSchool(async () => {
      for (const tool of toolsForSession(session)) outputs.push(await executeTool(session, tool.name, "{}"));
      for (const report of REPORTS.filter((r) => canViewReport(session, r))) outputs.push(await runReport(report.key, session, {}));
    });
    const leaks = findLeaks(serialize(outputs), alpha, schools, owner);
    // Not asserted: relying on the guard alone is allowed. Logged so a change in this defence in depth is visible.
    console.log(`[tenancy] with the guard off, AI tools + reports leak ${leaks.length} item(s)${leaks.length ? `: ${leaks.slice(0, 5).map((l) => l.value).join(", ")}` : ""}.`);
  });
});
