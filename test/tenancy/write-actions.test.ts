/**
 * Every server action, called by a signed-in school user with ids from another
 * school. Inputs are synthesised from each action's own validation errors
 * (see synth.ts), first with every id foreign, then with one foreign id among
 * the school's own. Afterwards:
 *   1. no other school's data has changed,
 *   2. no row anywhere points at a row of a different school,
 *   3. no action returned another school's data.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import ts from "typescript";
import type { UserRole } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { unguardedPrisma as db } from "@/lib/db";
import { buildOwnership, findLeaks, loadSampleIds, loadSchools, sampleId, serialize, signInAs, signOut, writeLeakReport, type SampleIds, type School } from "./harness";
import { byName, delegateName, foreignKeys, hasSchoolId, schoolFilter, tablesInOrder } from "./schools";
import { applyFixes, fuzzText, withIssues } from "./synth";
import { PER_SCHOOL_MODELS as perSchoolModels, modelFor } from "./id-fields";

const ACTIONS_DIR = resolve(__dirname, "../../src/actions");
const FUZZ_ROLES: UserRole[] = (process.env.TENANCY_FUZZ_ROLES ?? "SCHOOL_ADMIN,PRINCIPAL,ACCOUNTANT,TEACHER,PARENT").split(",") as UserRole[];
const CALL_TIMEOUT_MS = 15_000;
const MAX_ROUNDS = 12;

type Param = { name: string; type: string };
type ActionDef = { file: string; name: string; params: Param[] };
type Delegate = { findMany: (a: object) => Promise<Record<string, unknown>[]> };
const delegates = db as unknown as Record<string, Delegate>;

/** Exported async functions of every "use server" file, with their parameter names and declared types. */
function listActions(): ActionDef[] {
  const out: ActionDef[] = [];
  for (const file of readdirSync(ACTIONS_DIR).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))) {
    const text = readFileSync(join(ACTIONS_DIR, file), "utf8");
    const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    for (const st of src.statements) {
      if (!ts.isFunctionDeclaration(st) || !st.name) continue;
      const mods = ts.getModifiers(st) ?? [];
      if (!mods.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) || !mods.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)) continue;
      out.push({ file, name: st.name.text, params: st.parameters.map((p) => ({ name: p.name.getText(src), type: p.type?.getText(src) ?? "unknown" })) });
    }
  }
  return out;
}

// --- Fixtures ----------------------------------------------------------------

let schools: School[];
let viewer: School;
let foreign: School;
let samples: SampleIds;

/** Stable hash of every row of every per-school table belonging to `school`. */
async function fingerprint(school: School): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const model of tablesInOrder()) {
    const rows = await delegates[delegateName(model)].findMany({ where: schoolFilter(model, school.id)! });
    // Sorted as text: tables without an id column come back in no particular order.
    const text = rows.map((r) => serialize(r)).sort().join("\n");
    out.set(model.name, createHash("sha1").update(text).digest("hex") + `:${rows.length}`);
  }
  return out;
}

/** Another school's names or ids stored anywhere in `school`'s own rows (e.g. copied into an audit label). */
async function foreignDataIn(school: School): Promise<string[]> {
  const owner = await buildOwnership(schools);
  const found: string[] = [];
  for (const model of tablesInOrder()) {
    const rows = await delegates[delegateName(model)].findMany({ where: schoolFilter(model, school.id)! });
    for (const row of rows) {
      for (const leak of findLeaks(serialize(row), school, schools, owner)) found.push(`${model.name} ${String(row.id ?? "")}: ${leak.kind} ${leak.value} of ${leak.owner}`);
    }
  }
  return found;
}

/** Rows that point (by foreign key) at a row owned by a different school. */
async function crossSchoolLinks(): Promise<string[]> {
  const owner = await buildOwnership(schools);
  const found: string[] = [];
  for (const model of tablesInOrder()) {
    const fks = foreignKeys(model).filter((f) => perSchoolModels.has(f.type) && f.relationFromFields!.length === 1);
    if (fks.length === 0) continue;
    const cols = [...new Set(["schoolId", "id", ...fks.map((f) => f.relationFromFields![0])])].filter((c) => model.fields.some((f) => f.name === c));
    const rows = await delegates[delegateName(model)].findMany({ where: {}, select: Object.fromEntries(cols.map((c) => [c, true])) });
    const parentFk = hasSchoolId(model) ? null : fks.find((f) => f.isRequired && hasSchoolId(byName.get(f.type)!));
    for (const row of rows) {
      const rowOwner = typeof row.schoolId === "string"
        ? schools.find((s) => s.id === row.schoolId)?.slug
        : parentFk ? owner.get(String(row[parentFk.relationFromFields![0]])) : owner.get(String(row.id));
      if (!rowOwner) continue;
      for (const fk of fks) {
        const target = row[fk.relationFromFields![0]];
        if (typeof target !== "string") continue;
        const targetOwner = fk.type === "School" ? schools.find((s) => s.id === target)?.slug : owner.get(target);
        if (targetOwner && targetOwner !== rowOwner) found.push(`${model.name} ${String(row.id ?? "")} (${rowOwner}).${fk.relationFromFields![0]} → ${fk.type} ${target} (${targetOwner})`);
      }
    }
  }
  return found;
}

// --- Calling an action -------------------------------------------------------

const timeout = <T>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, fail) => setTimeout(() => fail(new Error("timed out")), CALL_TIMEOUT_MS))]);

/** Signs in as the role's first active login of the viewer school, repairing it if an earlier action disabled it. */
async function signInViewer(role: UserRole) {
  let user = await db.user.findFirst({ where: { schoolId: viewer.id, role, isActive: true }, orderBy: { createdAt: "asc" } });
  if (!user) {
    user = await db.user.findFirst({ where: { schoolId: viewer.id, role }, orderBy: { createdAt: "asc" } });
    if (!user) return null;
    await db.user.update({ where: { id: user.id }, data: { isActive: true } });
  }
  if (user.mustChangePassword) await db.user.update({ where: { id: user.id }, data: { mustChangePassword: false } });
  await db.school.update({ where: { id: viewer.id }, data: { isActive: true, readOnlyUntil: null } });
  return signInAs(user.id);
}

type Outcome = { label: string; succeeded: boolean; output: unknown; foreignIds: Set<string> };

/**
 * Calls one action, growing its input from its validation errors until it is
 * accepted or nothing more can be filled in. `foreignKey` picks which id
 * fields get the other school's ids ("*" = all of them).
 */
async function callAction(fn: (...args: unknown[]) => Promise<unknown>, def: ActionDef, role: UserRole, foreignKey: string, keysSeen: Set<string>): Promise<Outcome | null> {
  const foreignIds = new Set<string>();
  const id = (key: string) => {
    keysSeen.add(key);
    const school = foreignKey === "*" || foreignKey === key ? foreign : viewer;
    const value = sampleId(samples, modelFor(key, def.name), school);
    if (school === foreign) foreignIds.add(value);
    return value;
  };
  const isScalar = (t: string) => /^(string|number|boolean)(\s*\|.*)?$/.test(t.trim());
  const args: Record<number, unknown> = {};
  def.params.forEach((p, i) => {
    if (/ids?$/i.test(p.name)) args[i] = /ids$/i.test(p.name) ? [id(p.name.replace(/s$/, ""))] : id(p.name);
    else if (p.type.startsWith("boolean")) args[i] = true;
    else if (p.type.startsWith("number")) args[i] = 1;
    else args[i] = isScalar(p.type) ? fuzzText() : {};
  });
  const objectArg = def.params.findIndex((p) => !isScalar(p.type) && !/id$/i.test(p.name));
  let last: { result: unknown; error: unknown } = { result: undefined, error: undefined };
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const session = await signInViewer(role);
    if (!session) return null;
    const call = await withIssues(() => timeout(fn(...def.params.map((_, i) => args[i]))));
    last = call;
    if (call.issues.length === 0) break;
    const changed = applyFixes(args as Record<PropertyKey, unknown>, call.issues, () => (objectArg >= 0 ? objectArg : null), id);
    if (!changed) break;
  }
  const result = last.result as { error?: unknown } | undefined;
  const succeeded = last.error === undefined && !(result && typeof result === "object" && "error" in result && result.error);
  return { label: `${def.file}:${def.name} as ${role} (${foreignKey === "*" ? "all ids foreign" : `foreign ${foreignKey}`})`, succeeded, output: last.error ? String((last.error as Error).message ?? last.error) : last.result, foreignIds };
}

// --- The run -----------------------------------------------------------------

const findings = {
  changedOtherSchools: [] as string[],
  crossSchoolLinks: [] as string[],
  foreignDataStored: [] as string[],
  returnedForeignData: [] as string[],
  baselineLinks: [] as string[],
  baselineForeignData: [] as string[],
  /** Accepted with a foreign id but caused none of the above: worth a look, not necessarily a bug (e.g. "marked as read" on nothing). */
  acceptedForeignIds: [] as string[],
  /** Never got past validation or a business rule even with the school's own ids: the fuzz didn't reach their database code. */
  notReachedWithOwnIds: [] as string[],
  unresolvedIds: [] as string[],
};
let before: Map<string, Map<string, string>>;

beforeAll(async () => {
  schools = await loadSchools();
  viewer = schools.find((s) => s.tag === "ALPHA")!;
  foreign = schools.find((s) => s.tag === "BETA")!;
  samples = await loadSampleIds(schools);
  findings.baselineLinks = await crossSchoolLinks();
  findings.baselineForeignData = await foreignDataIn(viewer);
  before = new Map();
  for (const s of schools.filter((s) => s.id !== viewer.id)) before.set(s.slug, await fingerprint(s));
}, 600_000);

afterAll(() => {
  signOut();
  writeLeakReport("write-actions", findings);
});

describe("server actions with another school's ids", () => {
  const actions = listActions();

  it("the seeded schools start with no cross-school links or copied data", () => {
    expect(findings.baselineLinks).toEqual([]);
    expect(findings.baselineForeignData).toEqual([]);
  });

  it(`run as ${FUZZ_ROLES.join(", ")} without touching, linking to or returning another school's data`, async () => {
    let calls = 0;
    let accepted = 0;
    const owner = await buildOwnership(schools);
    for (const role of FUZZ_ROLES) {
      for (const def of actions) {
        const mod = (await import(/* @vite-ignore */ join(ACTIONS_DIR, def.file))) as Record<string, (...args: unknown[]) => Promise<unknown>>;
        const fn = mod[def.name];
        if (typeof fn !== "function") continue;
        for (const p of def.params) if (/id$/i.test(p.name) && !modelFor(p.name, def.name)) findings.unresolvedIds.push(`${def.file}:${def.name}(${p.name})`);

        const keysSeen = new Set<string>();
        // Own ids only (how far the fuzz gets), then every id foreign, then one foreign id at a time.
        const variants = ["", "*"];
        for (let v = 0; v < variants.length; v++) {
          const outcome = await callAction(fn, def, role, variants[v], keysSeen);
          if (v === 0) for (const k of keysSeen) variants.push(k);
          if (!outcome) break;
          calls++;
          if (outcome.succeeded) accepted++;
          if (v === 0 && !outcome.succeeded && keysSeen.size > 0) findings.notReachedWithOwnIds.push(`${outcome.label.replace(/ \(.*$/, "")}: ${serialize(outcome.output).slice(0, 160)}`);
          if (outcome.succeeded && outcome.foreignIds.size > 0) findings.acceptedForeignIds.push(`${outcome.label}: ${serialize(outcome.output).slice(0, 200)}`);
          // The foreign ids we sent may be echoed back; anything else of theirs may not.
          const text = serialize(outcome.output).replace(/[A-Za-z0-9_-]{20,64}/g, (t) => (outcome.foreignIds.has(t) ? "" : t));
          for (const leak of findLeaks(text, viewer, schools, owner)) findings.returnedForeignData.push(`${outcome.label}: ${leak.kind} ${leak.value} of ${leak.owner}`);
        }
      }
    }
    console.log(`[tenancy] ${calls} action calls, ${accepted} accepted; ${findings.acceptedForeignIds.length} accepted with a foreign id (see reports/write-actions.json).`);

    for (const [slug, hashes] of before) {
      const after = await fingerprint(schools.find((s) => s.slug === slug)!);
      for (const [model, hash] of hashes) if (after.get(model) !== hash) findings.changedOtherSchools.push(`${slug}.${model}: ${hash} → ${after.get(model)}`);
    }
    findings.crossSchoolLinks = await crossSchoolLinks();
    findings.foreignDataStored = await foreignDataIn(viewer);

    expect(calls).toBeGreaterThan(actions.length);
    expect(findings.changedOtherSchools).toEqual([]);
    expect(findings.crossSchoolLinks).toEqual([]);
    expect(findings.foreignDataStored).toEqual([]);
    expect(findings.returnedForeignData).toEqual([]);
  }, 3_600_000);
});
