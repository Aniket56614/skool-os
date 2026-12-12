import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { UserRole } from "@prisma/client";
import { unguardedPrisma as db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/guard";
import { credentialFingerprint, signSessionToken, type SessionPayload } from "@/lib/auth/session";
import { clearCookies, setCookie } from "./request";
import { CLONES, TEMPLATE_SLUG, delegateName, marker, schoolFilter, tablesInOrder } from "./schools";

export type School = { id: string; slug: string; tag: string | null };

/** The four schools: the Demo School (template) and its marked copies. */
export async function loadSchools(): Promise<School[]> {
  const rows = await db.school.findMany({ select: { id: true, slug: true } });
  const tagFor = (slug: string) => CLONES.find((c) => c.slug === slug)?.tag ?? null;
  return [TEMPLATE_SLUG, ...CLONES.map((c) => c.slug)].map((slug) => {
    const row = rows.find((r) => r.slug === slug);
    if (!row) throw new Error(`School ${slug} is missing from the test database.`);
    return { id: row.id, slug, tag: tagFor(slug) };
  });
}

/** Signs in as `userId` with a genuinely signed session cookie, then returns the session the real guard derives from it. */
export async function signInAs(userId: string): Promise<SessionPayload> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, include: { staff: { select: { id: true } } } });
  const token = await signSessionToken({
    userId: user.id,
    email: user.email,
    name: user.name ?? user.email,
    role: user.role,
    schoolId: user.schoolId,
    staffId: user.staff?.id ?? null,
    fingerprint: credentialFingerprint(user),
  });
  clearCookies();
  setCookie("school_session", token);
  const session = await getCurrentUser();
  if (!session) throw new Error(`Could not sign in as ${user.email}.`);
  // Temporary-password logins are refused by every action; the suite wants the real permissions.
  return { ...session, mustChangePassword: false };
}

export function signOut() {
  clearCookies();
}

/** One active login per role in a school (the first by creation), for the roles that school has. */
export async function loginsByRole(schoolId: string): Promise<Map<UserRole, string>> {
  const users = await db.user.findMany({ where: { schoolId, isActive: true }, orderBy: { createdAt: "asc" }, select: { id: true, role: true } });
  const out = new Map<UserRole, string>();
  for (const u of users) if (!out.has(u.role)) out.set(u.role, u.id);
  return out;
}

/** id → slug of the school that owns the row, over every per-school table. */
export async function buildOwnership(schools: School[]): Promise<Map<string, string>> {
  const owner = new Map<string, string>();
  const delegates = db as unknown as Record<string, { findMany: (a: object) => Promise<{ id: unknown }[]> }>;
  for (const model of tablesInOrder()) {
    if (!model.fields.some((f) => f.name === "id")) continue;
    for (const school of schools) {
      const rows = await delegates[delegateName(model)].findMany({ where: schoolFilter(model, school.id)!, select: { id: true } });
      for (const r of rows) if (typeof r.id === "string") owner.set(r.id, school.slug);
    }
  }
  return owner;
}

/** model → school slug → up to three row ids of that table in that school. */
export type SampleIds = Map<string, Map<string, string[]>>;

export async function loadSampleIds(schools: School[]): Promise<SampleIds> {
  const out: SampleIds = new Map();
  const delegates = db as unknown as Record<string, { findMany: (a: object) => Promise<{ id: unknown }[]> }>;
  for (const model of tablesInOrder()) {
    if (!model.fields.some((f) => f.name === "id")) continue;
    const bySchool = new Map<string, string[]>();
    for (const s of schools) {
      const rows = await delegates[delegateName(model)].findMany({ where: schoolFilter(model, s.id)!, select: { id: true }, take: 3, orderBy: { id: "asc" } });
      bySchool.set(s.slug, rows.map((r) => String(r.id)));
    }
    out.set(model.name, bySchool);
  }
  return out;
}

/** One id of `model` in `school` (the school's own id for School), or a placeholder that matches nothing. */
export function sampleId(samples: SampleIds, model: string | null, school: School): string {
  if (model === "School") return school.id;
  return (model && samples.get(model)?.get(school.slug)?.[0]) ?? `missing-${model ?? "unknown"}`;
}

/** JSON for anything a page, action or tool returns (Decimals, BigInts, Dates, buffers, React elements). */
export function serialize(value: unknown): string {
  const seen = new WeakSet();
  return JSON.stringify(value, (_k, v) => {
    if (typeof v === "bigint") return v.toString();
    if (typeof v === "function" || typeof v === "symbol") return undefined;
    if (v instanceof Uint8Array) return Buffer.from(v).toString("latin1");
    if (v && typeof v === "object") {
      if (seen.has(v)) return undefined;
      seen.add(v);
    }
    return v;
  }) ?? "";
}

const TOKEN = /[A-Za-z0-9_-]{20,64}/g;

export type Leak = { kind: "id" | "name"; value: string; owner: string };

/**
 * Everything in `text` that belongs to a school other than `viewer`: ids of
 * other schools' rows, and other schools' name markers ("BETA_…").
 */
export function findLeaks(text: string, viewer: School, schools: School[], owner: Map<string, string>): Leak[] {
  const leaks: Leak[] = [];
  const seen = new Set<string>();
  for (const token of text.match(TOKEN) ?? []) {
    const slug = owner.get(token);
    if (slug && slug !== viewer.slug && !seen.has(token)) {
      seen.add(token);
      leaks.push({ kind: "id", value: token, owner: slug });
    }
  }
  for (const other of schools) {
    if (!other.tag || other.slug === viewer.slug) continue;
    const at = text.indexOf(marker(other.tag));
    if (at >= 0) leaks.push({ kind: "name", value: text.slice(Math.max(0, at - 40), at + 60), owner: other.slug });
  }
  return leaks;
}

/** Writes a suite's findings to test/tenancy/reports/<name>.json (git-ignored) for reading after a failed run. */
export function writeLeakReport(name: string, findings: Record<string, string[]>) {
  const dir = resolve(__dirname, "reports");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.json`), JSON.stringify(findings, null, 2));
}

/** How many of the viewer's own rows appear in `text`, so a test can show it really looked at data. */
export function ownHits(text: string, viewer: School, owner: Map<string, string>): number {
  let n = 0;
  for (const token of new Set(text.match(TOKEN) ?? [])) if (owner.get(token) === viewer.slug) n++;
  // Downloads list names rather than ids.
  if (viewer.tag) n += text.split(marker(viewer.tag)).length - 1;
  return n;
}
